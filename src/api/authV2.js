import { api, clearAuthV2Session, refreshAuthV2Session, setAuthV2Token } from './client'

/**
 * The auth service, forwarded by the backend: /auth-v2/<path> reaches the
 * service's /auth/<path>, so /auth-v2/login here is its /auth/login. Login,
 * sign-up and profile saves answer with an access token (kept by the client,
 * sent as "Authorization: Bearer"); the refresh token is an httpOnly cookie.
 *
 * Every login, logout, student sign-up and password reset goes here.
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

  /**
   * Creates a pending evaluator; no tokens (they sign in once approved). The
   * backend saves the evaluator for admins too: 502 EVALUATOR_NOT_SAVED when
   * it could not, which means "try again".
   */
  registerEvaluatorComplete: (payload) =>
    api.post(`${V2}/register/evaluator/complete`, payload, NO_AUTH_RETRY),

  /**
   * Public: the auth service's own verification switches, per group
   * (`student`, `evaluator`, `application_access`), the ones its sign-up
   * enforces.
   */
  registrationConfig: (options) =>
    api.get(`${V2}/registration-config`, { ...options, ...NO_AUTH_RETRY }),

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
   * Signed in, verification due (see `verification_due.email` on /auth-v2/me):
   * opens an email code session for the account's own email. Answers with
   * session_id and email. 409 ALREADY_VERIFIED or VERIFICATION_NOT_REQUIRED
   * when there is nothing left to do.
   */
  verificationStart: () => api.post(`${V2}/verification/start`),

  /**
   * Finish once the email is verified: `{ session_id }`. Answers the auth
   * service's user (with `verification_due` and `email_verified`). 403
   * NOT_VERIFIED when the code was not confirmed yet.
   */
  verificationComplete: (sessionId) =>
    api.post(`${V2}/verification/complete`, { session_id: sessionId }),

  /**
   * `{ current_password, new_password, confirm_new_password }`. Answers
   * `{ message }`, signs out every session (refresh tokens revoked, cookie
   * cleared): sign in again after. A wrong current password is 401
   * CURRENT_PASSWORD_INCORRECT, an answer and not an expired session; any
   * other 401 means the access token ran out, so get a new one and try once more.
   */
  changePassword: (payload) =>
    api.post(`${V2}/change-password`, payload, NO_AUTH_RETRY).catch(async (err) => {
      if (err?.status !== 401 || err?.code === 'CURRENT_PASSWORD_INCORRECT') throw err
      if (!(await refreshAuthV2Session())) throw err
      return api.post(`${V2}/change-password`, payload, NO_AUTH_RETRY)
    }),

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

  /**
   * Staff first-login profile (admin and custom roles): `{ email,
   * mobile_number }`, the sign-in email and 10 digits. Opens a new email code
   * session each call and answers `{ session_id }`. 403 EMAIL_MISMATCH, 409
   * PHONE_TAKEN.
   */
  profileStart: (payload) => api.post(`${V2}/profile/start`, payload),

  /**
   * `{ session_id, email, mobile_number, employee_id }`, the same email and
   * mobile as at start. Answers the saved profile plus new tokens
   * (profile_completed true). 403 NOT_VERIFIED or IDENTIFIER_MISMATCH, 409
   * PHONE_TAKEN or EMPLOYEE_ID_TAKEN.
   */
  profileComplete: (payload) => api.post(`${V2}/profile/complete`, payload).then(adoptSession),
}

const SIGN_IN_UNAVAILABLE = "Sign-in isn't available right now. Try again in a few minutes."

/**
 * What the login page says for an account that cannot sign in. The
 * AUTH_SERVICE_* codes come from the backend's /auth-v2 forwarder: the service
 * is down (502), not set up (503) or too slow (504).
 */
const LOGIN_MESSAGES = {
  EVALUATOR_PENDING:
    'Your evaluator account is waiting for admin approval. You can sign in once it is approved.',
  ACCOUNT_DISABLED: 'This account is disabled. Contact your admin for help.',
  AUTH_SERVICE_UNAVAILABLE: SIGN_IN_UNAVAILABLE,
  AUTH_SERVICE_DISABLED: SIGN_IN_UNAVAILABLE,
  AUTH_SERVICE_TIMEOUT: SIGN_IN_UNAVAILABLE,
}

/** The error, with a clearer message for the codes above. */
export function withLoginMessage(err) {
  const message = LOGIN_MESSAGES[err?.code]
  if (message && err && typeof err === 'object') err.message = message
  return err
}
