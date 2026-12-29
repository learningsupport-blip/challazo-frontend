import { api } from './client'

/**
 * Body for POST /auth/register/start.
 *
 * The endpoint merges ONE identifier at a time into a registration session, and
 * requires at least one of email / mobile_number on every call. Passing a field
 * the user has not filled in yet would bind a placeholder onto the session, so
 * callers pass only the identifier they are verifying and let `session_id`
 * carry the rest.
 *
 * @throws {Error} when neither identifier is supplied — the backend rejects it.
 */
export function registerStartPayload({ role, sessionId, email, mobile }) {
  if (!email && !mobile) {
    throw new Error('Enter an email or a mobile number before starting registration.')
  }
  const payload = {}
  if (role) payload.role = role
  if (sessionId) payload.session_id = sessionId
  if (email) payload.email = email
  if (mobile) payload.mobile_number = mobile
  return payload
}

export const authApi = {
  registerStart: (payload) => api.post('/auth/register/start', payload),
  sendEmailOtp: (payload) => api.post('/auth/email/send-otp', payload),
  verifyEmailOtp: (payload) => api.post('/auth/email/verify-otp', payload),
  verifyPhoneToken: (payload) => api.post('/auth/verify-phone-token', payload),

  /**
   * Finish evaluator registration on a session whose email and mobile are both
   * verified. The account lands pending admin approval.
   */
  registerEvaluatorComplete: (payload) =>
    api.post('/auth/register/evaluator/complete', payload),

  /**
   * First-login profile for an account Super Admin created: `{ email }`, the
   * sign-in email. Opens a fresh email code session each call. Signed-in
   * write: the client sends the CSRF header as usual.
   */
  profileStart: (payload) => api.post('/auth/profile/start', payload),

  /**
   * `{ session_id, email, mobile_number, employee_id }` once the email code is
   * verified. The mobile is a plain field, not verified. 409 PHONE_TAKEN or
   * EMPLOYEE_ID_TAKEN.
   */
  profileComplete: (payload) => api.post('/auth/profile/complete', payload),

  /**
   * Public: which channels need an OTP right now, per group — `student`,
   * `evaluator` and `application_access`, each
   * `{ email_verification_enabled, mobile_verification_enabled }`. A channel
   * that is off is still collected on the form, just not verified.
   */
  registrationConfig: (options) => api.get('/auth/registration-config', options),

  /**
   * Signed in, verification due (see `verification_due.email` on /auth/me):
   * opens an email code session for the account's own email. Answers with
   * session_id and email.
   */
  verificationStart: () => api.post('/auth/verification/start'),

  /** Finish once the email is verified. Answers with the user profile. */
  verificationComplete: (sessionId) =>
    api.post('/auth/verification/complete', { session_id: sessionId }),

  /** Fetch the currently authenticated user's profile. */
  me: (options) => api.get('/auth/me', options),

  /**
   * Update your own profile: `{ first_name, last_name }`, plus `employee_id`
   * for Super Admin, Admin, custom roles and evaluators. Email and mobile are
   * never sent and cannot change. Answers with the same shape as GET /auth/me.
   * 409 EMPLOYEE_ID_TAKEN.
   */
  updateMe: (payload) => api.patch('/auth/me', payload),
}
