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
 * Codes that send a failed new-service login to the existing login. The rest
 * come from the backend's /auth-v2 forwarder: the service is down (502), not
 * set up (503) or too slow (504), or the account is not a student (403
 * AUTH_SERVICE_STUDENTS_ONLY). That last one is treated as a wrong password:
 * the same email and password can also be a Firebase account (the Super Admin,
 * for one), and the Firebase account wins.
 */
const OLD_LOGIN_CODES = [
  'INVALID_CREDENTIALS',
  'AUTH_SERVICE_UNAVAILABLE',
  'AUTH_SERVICE_DISABLED',
  'AUTH_SERVICE_TIMEOUT',
  'AUTH_SERVICE_STUDENTS_ONLY',
]

/**
 * Should a failed new-service login be tried again on the existing login?
 *
 * Yes for a wrong email or password: Super Admin, staff and everyone who signed
 * up before the switch are not in the new service yet. Yes also when the new
 * service cannot be reached (offline, not deployed, server error), so the
 * Super Admin can always sign in and turn the switch off. No for anything the
 * new service said about a real account there (disabled, pending approval).
 */
export function shouldUseOldLogin(err) {
  if (OLD_LOGIN_CODES.includes(err?.code)) return true
  const status = Number(err?.status)
  return status === 0 || status === 404 || status >= 500
}
