import { authV2Api } from '../api/authV2'
import { queryKeys } from '../lib/queryKeys'
import { useAsync } from './useAsync'

/**
 * Whether one verification group (`student`, `evaluator` or
 * `application_access`, see VERIFICATION_GROUPS) needs the email code. Fetched
 * once and kept for the visit.
 *
 * Always from the auth service (/auth-v2/registration-config): its switches
 * are the ones sign-up, the staff profile and the verification popup follow.
 *
 * A switch that is off only hides the Verify step: the email is still
 * collected, and stored as not verified. A response without the group (an
 * older API) falls back to the top-level flag. If the config cannot be
 * loaded, the code stays on: the API enforces the real setting either way.
 */
export function useRegistrationConfig(group) {
  const { data, loading, error } = useAsync(
    (options) => authV2Api.registrationConfig(options),
    { key: queryKeys.registrationConfig, staleTime: Infinity },
  )
  const config = data?.[group] || data
  return {
    ready: Boolean(data) || Boolean(error) || !loading,
    emailRequired: config?.email_verification_enabled !== false,
  }
}
