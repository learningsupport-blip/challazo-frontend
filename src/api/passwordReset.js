import { authApi } from './auth'
import { authV2Api } from './authV2'
import { AUTH_ERROR, authErrorCode } from './authErrors'

/** Which system a reset runs on: the existing one, or the new auth service. */
export const RESET_SERVICE = { OLD: 'old', NEW: 'new' }

/** This system has no account with that email (or no such route at all). */
const notThere = (err) =>
  authErrorCode(err) === AUTH_ERROR.ACCOUNT_NOT_FOUND || Number(err?.status) === 404

/** The new auth service could not answer: offline, 502, 503 or 504. */
const newServiceDown = (err) => [0, 502, 503, 504].includes(Number(err?.status))

/**
 * Open a password reset on whichever system has the account, like login does.
 *
 * Switch on: the new service first; an unknown email (or the service being
 * down) goes to the existing reset. Switch off: the existing reset first; an
 * unknown email is tried on the new service, and if that does not know it
 * either, or cannot answer, the existing reset's error is the one shown.
 *
 * @returns {Promise<{ service: string, data: object }>}
 */
export async function startPasswordReset(email, { authServiceOn }) {
  const viaNew = () =>
    authV2Api.forgotPasswordStart({ email }).then((data) => ({ service: RESET_SERVICE.NEW, data }))
  const viaOld = () =>
    authApi.forgotPasswordStart({ email }).then((data) => ({ service: RESET_SERVICE.OLD, data }))

  if (authServiceOn) {
    return viaNew().catch((err) => {
      if (notThere(err) || newServiceDown(err)) return viaOld()
      throw err
    })
  }

  return viaOld().catch((oldErr) => {
    if (authErrorCode(oldErr) !== AUTH_ERROR.ACCOUNT_NOT_FOUND) throw oldErr
    return viaNew().catch((newErr) => {
      throw notThere(newErr) || newServiceDown(newErr) ? oldErr : newErr
    })
  })
}
