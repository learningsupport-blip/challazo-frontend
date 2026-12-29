import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authApi } from '../api/auth'
import { authV2Api, isAuthServiceNotLinked, withLoginMessage } from '../api/authV2'
import {
  ApiError,
  clearAuthV2Session,
  clearCsrfToken,
  hasAuthV2Session,
  onSessionExpired,
} from '../api/client'
import { clearQueryCache } from '../lib/queryCache'
import { prefetchForRole } from '../lib/prefetch'
import { identifyUser, trackEvent } from '../lib/logrocket'
import { ROLES } from '../utils/constants'

/**
 * How often a visible tab re-checks that its session is still alive. The token
 * lasts an hour, so this is about noticing the expiry when the user comes back
 * to the tab — not about polling it down to the second.
 */
const REVALIDATE_MS = 60_000

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext(null)

/**
 * The signed-in user. Everyone signs in through the auth service.
 *
 * A student is read from the auth service. A staff user (Super Admin, Admin,
 * custom role, evaluator) is read from the backend's /auth/me with the same
 * token: Firestore owns their role, permissions, approval and profile, and the
 * auth service's copy can lag behind. That call is also where the backend
 * answers 409 AUTH_SERVICE_NOT_LINKED.
 */
async function fetchMe() {
  const me = await authV2Api.me()
  return me?.role && me.role !== ROLES.STUDENT ? authApi.me() : me
}

/** Token and transport fields a sign-up or profile-save response carries next to the user. */
const SESSION_FIELDS = ['access_token', 'token_type', 'expires_in', 'csrf_token', 'message']

/** The user in a new-service sign-up or profile-save response (login body: user_id, not id). */
function userFromSessionResponse(data) {
  const user = { ...data }
  SESSION_FIELDS.forEach((key) => delete user[key])
  if (!user.id && user.user_id) user.id = user.user_id
  return user
}

/**
 * Provides authentication state. The access token lives in memory only; a
 * marker in localStorage says this browser has a session, and the client gets
 * a fresh token from /auth-v2/refresh on the first call after a reload.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // Distinguishes "signed out because the hour ran out" from "signed out
  // because you asked to be", so the login screen can explain itself.
  const [sessionExpired, setSessionExpired] = useState(false)

  /** Read and keep the signed-in user. Throws what the API answered. */
  const loadUser = useCallback(async () => {
    // No session in this browser: signed out, with no call to make.
    if (!hasAuthV2Session()) {
      setUser(null)
      return null
    }
    // With no token after a reload, the client refreshes once and replays this.
    const me = await fetchMe()
    setUser(me)
    return me
  }, [])

  /** After a failed user read: signed out. Answers null. */
  const dropUser = useCallback((err) => {
    // 401/403 simply means "not logged in".
    if (!(err instanceof ApiError)) throw err
    // An account the backend will not take (not linked yet) is no use either.
    if (isAuthServiceNotLinked(err)) clearAuthV2Session()
    clearCsrfToken()
    setUser(null)
    return null
  }, [])

  const refresh = useCallback(() => loadUser().catch(dropUser), [loadUser, dropUser])

  useEffect(() => {
    let active = true
    ;(async () => {
      const me = await refresh()
      // Warm role dashboards in the background while the shell paints — not
      // for an unfinished profile, which the API refuses with 403s.
      if (me?.role && me.profile_completed !== false) prefetchForRole(me.role)
      if (active) setLoading(false)
    })()
    return () => {
      active = false
    }
  }, [refresh])

  /**
   * Tear down a session that died under the user.
   *
   * Deliberately does not navigate: ProtectedRoute already redirects the
   * moment `user` goes null, and it captures the current location as `from`.
   * A second redirect from here would race it and lose that return path.
   */
  const expireSession = useCallback(() => {
    clearAuthV2Session()
    clearCsrfToken()
    clearQueryCache()
    setUser(null)
    setSessionExpired(true)
  }, [])

  // Tie the recording to whoever is signed in (re-runs after a profile edit,
  // so a new name reaches LogRocket too). Signed-out sessions stay anonymous.
  useEffect(() => {
    if (user) identifyUser(user)
  }, [user])

  // Only a session we believed was alive can expire. Subscribing while logged
  // out would catch the landing page's own /auth/me probe and bounce every
  // visitor to the login screen.
  const expiredRef = useRef(false)

  useEffect(() => {
    if (!user) return undefined

    // Fresh session — re-arm the once-only guard.
    expiredRef.current = false

    return onSessionExpired(() => {
      // A dashboard fires several requests at once and they all 401 together;
      // the first one is the one that means anything.
      if (expiredRef.current) return
      expiredRef.current = true
      expireSession()
    })
  }, [user, expireSession])

  // Nothing pushes an expiry, so a tab left open goes stale with no outward
  // sign. Re-check when the user comes back, so they land on the login screen
  // rather than discovering it through a save that fails.
  useEffect(() => {
    if (!user) return undefined

    let lastCheckedAt = Date.now()

    const revalidate = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastCheckedAt < REVALIDATE_MS) return
      lastCheckedAt = Date.now()
      // A 401 reaches onSessionExpired on its own; there is nothing to do with
      // the rejection here beyond not letting it surface as unhandled.
      fetchMe().catch(() => {})
    }

    window.addEventListener('focus', revalidate)
    document.addEventListener('visibilitychange', revalidate)

    return () => {
      window.removeEventListener('focus', revalidate)
      document.removeEventListener('visibilitychange', revalidate)
    }
  }, [user])

  const login = useCallback(
    async (credentials) => {
      setSessionExpired(false)
      // A wrong password, a pending evaluator, a disabled account or the
      // service being unreachable is shown as it is, with a clear message.
      await authV2Api.login(credentials).catch((err) => {
        throw withLoginMessage(err)
      })
      const me = await loadUser().catch((err) => {
        const dropped = dropUser(err)
        // A staff account the backend will not take yet (409
        // AUTH_SERVICE_NOT_LINKED): its session is cleared and the reason shown.
        if (isAuthServiceNotLinked(err)) throw withLoginMessage(err)
        return dropped
      })
      // Prefetch starts before navigation so the destination page often hits a warm cache.
      if (me?.role && me.profile_completed !== false) prefetchForRole(me.role)
      if (me) trackEvent('Signed In', { role: me.role || '' })
      return me
    },
    [loadUser, dropUser],
  )

  /**
   * Continue on a new-service session that sign-up or a profile save just
   * started (the client already holds its access token). Reads the user as
   * after a login; if /auth-v2/me cannot answer while the session is still
   * there, the user in the response itself is used, so the student goes on to
   * the next screen instead of the login page. Only a refused session
   * (refresh failed, so the client cleared it) ends here signed out.
   */
  const continueAuthV2Session = useCallback(
    async (data) => {
      setSessionExpired(false)
      const me = await refresh()
      if (me || !hasAuthV2Session() || !data?.role) return me
      const fallback = userFromSessionResponse(data)
      setUser(fallback)
      return fallback
    },
    [refresh],
  )

  /** Drop the expiry notice, e.g. after a password reset, which is not an expiry. */
  const clearSessionExpired = useCallback(() => setSessionExpired(false), [])

  const logout = useCallback(async () => {
    try {
      await authV2Api.logout()
    } finally {
      clearAuthV2Session()
      clearCsrfToken()
      clearQueryCache()
      setUser(null)
      // Leaving on purpose is not an expiry — don't explain it as one.
      setSessionExpired(false)
    }
  }, [])

  const value = useMemo(
    () => ({
      user,
      loading,
      isAuthenticated: !!user,
      sessionExpired,
      refresh,
      login,
      continueAuthV2Session,
      clearSessionExpired,
      logout,
      setUser,
    }),
    [
      user,
      loading,
      sessionExpired,
      refresh,
      login,
      continueAuthV2Session,
      clearSessionExpired,
      logout,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
