import { api, download } from './client'

export const adminApi = {
  /**
   * All non-admin users, as a plain array. Overview uses GET /admin/overview
   * for its counts, so this stays for any caller that still wants the full list.
   */
  getUsers: (options) => api.get('/admin/users', options),

  /**
   * One page of users: `page` (1-based), `page_size` (max 100), `role`, `q`,
   * `university_id` (one college's users; an unknown id answers 400),
   * `product_id` (one product's users; an unknown id answers 400).
   * Sending `page` makes the backend answer `{ items, total, page, page_size }`;
   * an older backend ignores the params and still returns the full array.
   * Empty values are left out of the query string.
   */
  getUsersPage: (params, options) => {
    const search = new URLSearchParams()
    Object.entries(params).forEach(([name, value]) => {
      if (value !== undefined && value !== null && value !== '') search.set(name, String(value))
    })
    return api.get(`/admin/users?${search}`, options)
  },

  /**
   * Download the students matching `university_id`, `product_id` and `q` as a CSV — every
   * match, not one page, so `page` and `page_size` are never sent. Saved under
   * the backend's filename, `students.csv` if it sends none. 400 for an
   * unknown `university_id`. Resolves to the filename used.
   */
  exportStudents: ({ university_id, product_id, q } = {}, options) => {
    const search = new URLSearchParams({ role: 'student' })
    if (university_id) search.set('university_id', String(university_id))
    if (product_id) search.set('product_id', String(product_id))
    if (q) search.set('q', String(q))
    return download(`/admin/users/export?${search}`, { fallbackName: 'students.csv', ...options })
  },

  /**
   * Overview counts and the newest five pending evaluators. The hackathon
   * list is still GET /hackathons. Student and evaluator management pages
   * keep their own list calls.
   */
  getOverview: (options) => api.get('/admin/overview', options),

  /** Evaluator registrations awaiting approval. */
  getPendingEvaluators: (options) => api.get('/admin/evaluators/pending', options),

  /** All evaluator accounts. */
  getEvaluators: (options) => api.get('/admin/evaluators', options),

  /** Approved evaluators available for submission assignment. */
  getApprovedEvaluators: (options) =>
    api.get('/admin/evaluators?approval_status=approved', options),

  /**
   * One evaluator's full record (mobile number included). 404
   * EVALUATOR_NOT_FOUND for a missing id or one that is not an evaluator.
   */
  getEvaluator: (userId, options) => api.get(`/admin/evaluators/${userId}`, options),

  /**
   * Super Admin only: delete an evaluator's profile and Firebase login. Their
   * assigned submissions stay and become unassigned; they are taken off every
   * hackathon's evaluator list. 409 NOT_AN_EVALUATOR, 403 for anyone else.
   */
  deleteEvaluator: (userId, options) => api.delete(`/admin/evaluators/${userId}`, options),

  /** Approve a pending evaluator. */
  approveEvaluator: (userId, options) =>
    api.post(`/admin/evaluators/${userId}/approve`, undefined, options),

  /** Fetch a single user's details. */
  getUser: (userId, options) => api.get(`/admin/user/${userId}`, options),

  /**
   * Super Admin only: delete a student's profile and Firebase login. Their
   * enrollments and team places go with them; their submissions stay.
   * 404 USER_NOT_FOUND, 409 NOT_A_STUDENT, 403 for a normal admin.
   */
  deleteUser: (userId, options) => api.delete(`/admin/user/${userId}`, options),

  /** Update a user's profile (name only per the API). */
  updateUser: (userId, payload, options) =>
    api.patch(`/admin/user/${userId}`, payload, options),

  /** Application settings (profile password + wipeable collections). Super Admin only. */
  getSettings: (options) => api.get('/super-admin/settings', options),

  /** Change the Profile Password used for destructive actions. Does not sign the user out. */
  changeProfilePassword: (payload, options) =>
    api.post('/super-admin/settings/change-profile-password', payload, options),

  /**
   * Super Admin: verification switches per group — `student`, `evaluator` and
   * `application_access` (admin + custom), each
   * `{ email_verification_enabled, mobile_verification_enabled }` — plus
   * pending_count, released_count and released_now. The top-level pair repeats
   * the student group for older screens.
   */
  getRegistrationSettings: (options) =>
    api.get('/super-admin/settings/registration', options),

  /** All three groups together: `{ student, evaluator, application_access }`. Same shape back as the GET. */
  updateRegistrationSettings: (payload, options) =>
    api.put('/super-admin/settings/registration', payload, options),

  /**
   * Mark the oldest `batchSize` (1–500) waiting people — students, evaluators
   * and Application Access accounts whose group has a box checked — to see the
   * verification popup on their next sign-in. Sends no email itself; people
   * already marked are skipped. 400 while every box in every group is off.
   */
  releaseVerification: (batchSize, options) =>
    api.post('/super-admin/settings/registration/release', { batch_size: batchSize }, options),

  /**
   * Super Admin: how video AI analysis is split between the personal and the
   * company evaluator service — mode (personal, company or both), personal_share, company_share, next_index,
   * sequence, summary, scope and workers (key, name, project_id, configured,
   * share, url). GitHub AI evaluation is not part of it.
   */
  getEvaluationRouting: (options) =>
    api.get('/super-admin/settings/evaluation-routing', options),

  /**
   * `{ mode, personal_share, company_share }`; mode is personal, company or
   * both. Shares are 0–20 and both must be above 0 for mode both
   * (400 otherwise, reason in `detail`). Same shape back as the GET; saving
   * restarts the pattern from its first video.
   */
  updateEvaluationRouting: (payload, options) =>
    api.put('/super-admin/settings/evaluation-routing', payload, options),

  /**
   * Super Admin: `{ use_auth_service }`. On, sign-up and login go to the new
   * auth service (through /auth-v2); off, they work as before. The public
   * /auth/registration-config repeats the value for the sign-up and login pages.
   */
  getAuthServiceSetting: (options) => api.get('/super-admin/settings/auth-service', options),

  /** `{ use_auth_service: boolean }`. Same shape back as the GET. */
  updateAuthServiceSetting: (payload, options) =>
    api.put('/super-admin/settings/auth-service', payload, options),

  /**
   * Super Admin: send every product, university and batch to the auth service.
   * Answers `{ message, products, universities, batches }` (counts sent).
   * 400 AUTH_SERVICE_NOT_CONFIGURED when the server has no auth service URL,
   * 502 AUTH_SERVICE_SYNC_FAILED when the auth service refuses or is down.
   */
  syncAuthServiceCatalog: (options) =>
    api.post('/admin/auth-service/sync-catalog', undefined, options),

  /** Wipe wipeable collections after Profile Password + confirm phrase. */
  resetDatabase: (payload, options) =>
    api.post('/super-admin/settings/reset-database', payload, options),

  /*
   * Delete one hackathon and everything attached to it (submissions, videos,
   * AI reports, scores, teams, enrollments). Student accounts and other
   * hackathons stay. Unlike hackathonsApi.delete, which removes only the
   * hackathon document and leaves its submissions behind.
   */

  /** `[{ hackathon_id, name }]`, sorted by name. */
  listHackathonsForDeletion: (options) => api.get('/super-admin/settings/hackathons', options),

  /** What would go: `{ hackathon_id, name, submission_count, team_count, enrollment_count }`. */
  previewHackathonDeletion: (hackathonId, options) =>
    api.get(`/super-admin/settings/hackathons/${encodeURIComponent(hackathonId)}`, options),

  /**
   * Body: `{ profile_password, confirm_name }`. Answers with message and
   * deleted_counts. 400 for a wrong password or name, 404 if already gone.
   */
  deleteHackathonData: (hackathonId, payload, options) =>
    api.post(
      `/super-admin/settings/hackathons/${encodeURIComponent(hackathonId)}/delete`,
      payload,
      options,
    ),
}
