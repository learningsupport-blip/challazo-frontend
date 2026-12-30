import { api } from './client'

/**
 * The backend's own /auth routes that are left: the staff first-login profile,
 * the account verification popup, the registration settings and /auth/me.
 * Sign-up, sign-in and passwords go to the auth service (authV2Api).
 */
export const authApi = {
  /** Email code for the staff profile and the verification popup sessions. */
  sendEmailOtp: (payload) => api.post('/auth/email/send-otp', payload),
  verifyEmailOtp: (payload) => api.post('/auth/email/verify-otp', payload),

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
   * Public: whether the email code is asked right now, per group — `student`,
   * `evaluator` and `application_access`, each `{ email_verification_enabled }`.
   * An email whose code is off is still collected, just not verified.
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
