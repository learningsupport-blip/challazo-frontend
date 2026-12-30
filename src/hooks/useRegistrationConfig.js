import { authApi } from '../api/auth'
import { authV2Api } from '../api/authV2'
import { queryKeys } from '../lib/queryKeys'
import { useAsync } from './useAsync'

/**
 * Whether one verification group (`student`, `evaluator` or
 * `application_access`, see VERIFICATION_GROUPS) needs the email code. Fetched
 * once and kept for the visit.
 *
 * By default from the backend's public GET /auth/registration-config, which
 * the staff profile follows. `authService: true` reads the auth service's own
 * copy instead (/auth-v2/registration-config): the one its sign-up enforces.
 *
 * A switch that is off only hides the Verify step: the email is still
 * collected, and stored as not verified. A response without the group (an
 * older API) falls back to the top-level flag. If the config cannot be
 * loaded, the code stays on: the API enforces the real setting either way.
 */
export function useRegistrationConfig(group, { authService = false } = {}) {
  const { data, loading, error } = useAsync(
    (options) =>
      authService ? authV2Api.registrationConfig(options) : authApi.registrationConfig(options),
    {
      key: authService ? queryKeys.authServiceRegistrationConfig : queryKeys.registrationConfig,
      staleTime: Infinity,
    },
  )
  const config = data?.[group] || data
  return {
    ready: Boolean(data) || Boolean(error) || !loading,
    emailRequired: config?.email_verification_enabled !== false,
  }
}
