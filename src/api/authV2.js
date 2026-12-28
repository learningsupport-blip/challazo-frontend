import { api, clearAuthV2Session, setAuthV2Token } from './client'

/**
 * The new auth service, forwarded by the backend: /auth-v2/<path> reaches the
 * service's /auth/<path>, so /auth-v2/login here is its /auth/login. Paths and
 * JSON fields are the same as the backend's /auth endpoints; only login,
 * sign-up and profile saves differ: they answer with an access token (kept by
 * the client, sent as "Authorization: Bearer") instead of a session cookie.
 *
 * Used only while Super Admin's "Use new auth service" is on, and for the
 * people who signed in through it. Everything else stays on authApi.
 */
const V2 = '/auth-v2'

/** A 401 from these is an answer (wrong password, bad code), not an expired session. */
const NO_AUTH_RETRY = { skipAuthRetry: true }

/** Keep the access token a response carries, and pass the response on. */
function adoptSession(data) {
  if (data?.access_token) setAuthV2Token(data.access_token)
  return data
}

export const authV2Api = {
  registerStart: (payload) => api.post(`${V2}/register/start`, payload, NO_AUTH_RETRY),
  sendEmailOtp: (payload) => api.post(`${V2}/email/send-otp`, payload, NO_AUTH_RETRY),
  verifyEmailOtp: (payload) => api.post(`${V2}/email/verify-otp`, payload, NO_AUTH_RETRY),

  /** Creates the student and signs them in. */
  registerComplete: (payload) =>
    api.post(`${V2}/register/complete`, payload, NO_AUTH_RETRY).then(adoptSession),

  login: (payload) => api.post(`${V2}/login`, payload, NO_AUTH_RETRY).then(adoptSession),

  /** Revokes the refresh token. The local session is cleared even when this fails. */
  logout: () =>
    api.post(`${V2}/logout`, undefined, NO_AUTH_RETRY).then(
      (data) => {
        clearAuthV2Session()
        return data
      },
      (err) => {
        clearAuthV2Session()
        throw err
      },
    ),

  me: (options) => api.get(`${V2}/me`, options),

  /**
   * Forgot password, email OTP only (no phone step): `{ email }` opens a reset
   * session and emails the code, answering `{ session_id, message }`. Verify
   * with email/verify-otp; email/send-otp is only for Resend. 404
   * ACCOUNT_NOT_FOUND (unknown email), 403 ACCOUNT_DISABLED, 429
   * RESEND_COOLDOWN (60 s) or RATE_LIMITED (5 codes an hour per email).
   */
  forgotPasswordStart: (payload) =>
    api.post(`${V2}/forgot-password/start`, payload, NO_AUTH_RETRY),

  /**
   * `{ session_id, new_password, confirm_password }` once the email is
   * verified. Answers `{ email, message }` and sets no cookies: sign in after.
   */
  forgotPasswordReset: (payload) =>
    api.post(`${V2}/forgot-password/reset`, payload, NO_AUTH_RETRY),

  /**
   * `{ mobile_number }`. Answers `{ session_id, mobile_number,
   * mobile_verification_required, product_category }`; the new service never
   * asks for a phone OTP, so mobile_verification_required is always false.
   */
  studentProfileStart: (payload) => api.post(`${V2}/student-profile/start`, payload),

  /** Answers the updated profile plus new tokens (profile_completed true). */
  studentProfileComplete: (payload) =>
    api.post(`${V2}/student-profile/complete`, payload).then(adoptSession),
}

/**
 * 409 from the backend on the first signed-in call after a new-service login
 * (its /auth/me, for one): a staff account of the auth service whose email
 * belongs to a Firebase account that is not linked to it yet. The Firebase
 * account wins, so the new-service session is dropped for the existing login.
 */
export const AUTH_SERVICE_NOT_LINKED = 'AUTH_SERVICE_NOT_LINKED'

export const isAuthServiceNotLinked = (err) => err?.code === AUTH_SERVICE_NOT_LINKED

/**
 * Codes that send a failed new-service login to the existing login. The rest
 * come from the backend's /auth-v2 forwarder: the service is down (502), not
 * set up (503) or too slow (504). AUTH_SERVICE_STUDENTS_ONLY is no longer sent
 * (staff sign in there now) and AUTH_SERVICE_NOT_LINKED comes after the login,
 * not from it; both are kept here as a wrong password, since the same email and
 * password can also be a Firebase account, and the Firebase account wins.
 */
const OLD_LOGIN_CODES = [
  'INVALID_CREDENTIALS',
  'AUTH_SERVICE_UNAVAILABLE',
  'AUTH_SERVICE_DISABLED',
  'AUTH_SERVICE_TIMEOUT',
  'AUTH_SERVICE_STUDENTS_ONLY',
  AUTH_SERVICE_NOT_LINKED,
]

/** What the login page says for a real new-service account that cannot sign in. */
const LOGIN_MESSAGES = {
  EVALUATOR_PENDING:
    'Your evaluator account is waiting for admin approval. You can sign in once it is approved.',
  ACCOUNT_DISABLED: 'This account is disabled. Contact your admin for help.',
}

/** The error, with a clearer message for a pending evaluator or a disabled account. */
export function withLoginMessage(err) {
  const message = LOGIN_MESSAGES[err?.code]
  if (message && err && typeof err === 'object') err.message = message
  return err
}

/**
 * Should a failed new-service login be tried again on the existing login?
 *
 * Yes for a wrong email or password: Super Admin, staff and everyone who signed
 * up before the switch are not in the new service yet. Yes also when the new
 * service cannot be reached (offline, not deployed, server error), so the
 * Super Admin can always sign in and turn the switch off. No for anything the
 * new service said about a real account there (403 ACCOUNT_DISABLED, 403
 * EVALUATOR_PENDING): that is shown as it is.
 */
export function shouldUseOldLogin(err) {
  if (OLD_LOGIN_CODES.includes(err?.code)) return true
  const status = Number(err?.status)
  return status === 0 || status === 404 || status >= 500
}
