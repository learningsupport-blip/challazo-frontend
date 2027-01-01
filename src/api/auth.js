import { api } from './client'

/**
 * The backend's own /auth routes that are left: /auth/me. Sign-up, sign-in,
 * passwords, the email switches, the "Verify your account" popup and the
 * first-login profiles go to the auth service (authV2Api).
 */
export const authApi = {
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
