import { authApi } from './auth'
import { authV2Api } from './authV2'
import {
  AUTH_ERROR,
  authErrorCode,
  passwordResetErrorMessage,
  resendCooldownSeconds,
} from './authErrors'

/** Which system a reset runs on: the existing one, or the new auth service. */
export const RESET_SERVICE = { OLD: 'old', NEW: 'new' }

/** This system has no account with that email (or no such route at all). */
const notThere = (err) =>
  authErrorCode(err) === AUTH_ERROR.ACCOUNT_NOT_FOUND || Number(err?.status) === 404

/**
 * Switch off: the existing reset cannot take this email, so the new service is
 * tried. Either it has no such account, or the account has no mobile number on
 * file (new-service students may exist there without one).
 */
const OLD_RESET_FALLBACK_CODES = [AUTH_ERROR.ACCOUNT_NOT_FOUND, AUTH_ERROR.PHONE_NOT_ON_FILE]

/** The new auth service could not answer: offline, 502, 503 or 504. */
const newServiceDown = (err) => [0, 502, 503, 504].includes(Number(err?.status))

/** Mark an error as the new service's, so the page words it for that flow. */
function fromNewService(err) {
  if (err && typeof err === 'object') err.resetService = RESET_SERVICE.NEW
  return err
}

/**
 * Open a password reset on whichever system has the account, like login does.
 * Both start calls email the code themselves.
 *
 * Switch on: the new service first; an unknown email (or the service being
 * down) goes to the existing reset. Switch off: the existing reset first; an
 * unknown email, or an account with no mobile number on file, is tried on the
 * new service, and if that does not know it either, or cannot answer, the
 * existing reset's error is the one shown.
 * Anything else the new service says about an account it has (disabled, too
 * many codes) is shown as it is, with no fallback.
 *
 * @returns {Promise<{ service: string, data: object }>}
 */
export async function startPasswordReset(email, { authServiceOn }) {
  const viaNew = () =>
    authV2Api.forgotPasswordStart({ email }).then(
      (data) => ({ service: RESET_SERVICE.NEW, data }),
      (err) => {
        throw fromNewService(err)
      },
    )
  const viaOld = () =>
    authApi.forgotPasswordStart({ email }).then((data) => ({ service: RESET_SERVICE.OLD, data }))

  if (authServiceOn) {
    return viaNew().catch((err) => {
      if (notThere(err) || newServiceDown(err)) return viaOld()
      throw err
    })
  }

  return viaOld().catch((oldErr) => {
    if (!OLD_RESET_FALLBACK_CODES.includes(authErrorCode(oldErr))) throw oldErr
    return viaNew().catch((newErr) => {
      throw notThere(newErr) || newServiceDown(newErr) ? oldErr : newErr
    })
  })
}

/**
 * Text for a new-service reset failure. Its start and send-otp allow one code
 * a minute and five an hour per email (429 RESEND_COOLDOWN / RATE_LIMITED);
 * the rest reads as in the existing reset.
 */
export function newServiceResetMessage(err, fallback) {
  switch (authErrorCode(err)) {
    case AUTH_ERROR.RESEND_COOLDOWN:
      return `A code was sent to this email less than a minute ago. Wait ${resendCooldownSeconds(err)} seconds and try again.`
    case AUTH_ERROR.RATE_LIMITED:
      return 'Too many codes for this email. You can ask for 5 codes an hour, so try again later.'
    case AUTH_ERROR.ACCOUNT_DISABLED:
      return 'This account is disabled, so its password cannot be reset. Contact support.'
    case AUTH_ERROR.NOT_VERIFIED:
      return 'Verify your email before setting a new password.'
    default:
      return passwordResetErrorMessage(err, fallback)
  }
}

/** Text for a reset failure from either system. */
export function resetErrorMessage(err, fallback) {
  return err?.resetService === RESET_SERVICE.NEW
    ? newServiceResetMessage(err, fallback)
    : passwordResetErrorMessage(err, fallback)
}
