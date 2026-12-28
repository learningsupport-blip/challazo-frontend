import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authApi } from '../api/auth'
import { authV2Api, shouldUseOldLogin } from '../api/authV2'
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

/**
 * How often a visible tab re-checks that its session is still alive. The token
 * lasts an hour, so this is about noticing the expiry when the user comes back
 * to the tab — not about polling it down to the second.
 */
const REVALIDATE_MS = 60_000

// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext(null)

/** The signed-in user, from the service this session belongs to. */
const fetchMe = () => (hasAuthV2Session() ? authV2Api.me() : authApi.me())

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
 * Provides authentication state. Because the backend uses an HttpOnly cookie,
 * we determine the session by calling /auth/me on mount rather than reading a
 * token from JS.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // Distinguishes "signed out because the hour ran out" from "signed out
  // because you asked to be", so the login screen can explain itself.
  const [sessionExpired, setSessionExpired] = useState(false)

  // Super Admin's "Use new auth service" switch, read once from the public
  // /auth-mode. Off until known, and off when it cannot be read: then sign-up
  // and login work exactly as before.
  const [authServiceOn, setAuthServiceOn] = useState(false)
  const [authServiceReady, setAuthServiceReady] = useState(false)
  const authServiceFlagRef = useRef(null)

  const loadAuthServiceFlag = useCallback(() => {
    if (!authServiceFlagRef.current) {
      authServiceFlagRef.current = authApi
        .authMode()
        .then(
          (mode) => mode?.use_auth_service === true,
          () => false,
        )
        .then((on) => {
          setAuthServiceOn(on)
          setAuthServiceReady(true)
          return on
        })
    }
    return authServiceFlagRef.current
  }, [])

  const refresh = useCallback(async () => {
    try {
      // A new-service session restores itself here: with no token after a
      // reload, the client refreshes once and replays this call.
      const me = await fetchMe()
      if (!hasAuthV2Session()) {
        try {
          await authApi.csrf()
        } catch {
          // Session is valid; CSRF bootstrap is best-effort (login JSON still works).
        }
      }
      setUser(me)
      return me
    } catch (err) {
      // 401/403 simply means "not logged in".
      if (!(err instanceof ApiError)) throw err
      clearCsrfToken()
      setUser(null)
      return null
    }
  }, [])

  useEffect(() => {
    loadAuthServiceFlag()
  }, [loadAuthServiceFlag])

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
      // Switch on: the new service first. A wrong password there (or the
      // service unreachable) falls back to the existing login, so Super Admin
      // and staff, who are not in the new service yet, can still sign in.
      const switchOn = await loadAuthServiceFlag()
      const viaNewService =
        switchOn &&
        (await authV2Api.login(credentials).then(
          () => true,
          (err) => {
            if (!shouldUseOldLogin(err)) throw err
            return false
          },
        ))
      if (!viaNewService) {
        clearAuthV2Session()
        await authApi.login(credentials).catch((oldErr) => {
          // Switch on: the new service was already tried, so this is final.
          // Switch off: someone who signed up through the new service is not
          // in the existing login, so a wrong email or password (401) is tried
          // there too. If that fails too (wrong password, service down), the
          // original "Invalid email or password" is shown.
          if (switchOn || oldErr?.status !== 401) throw oldErr
          return authV2Api.login(credentials).catch((newErr) => {
            throw shouldUseOldLogin(newErr) ? oldErr : newErr
          })
        })
      }
      const me = await refresh()
      // Prefetch starts before navigation so the destination page often hits a warm cache.
      if (me?.role && me.profile_completed !== false) prefetchForRole(me.role)
      if (me) trackEvent('Signed In', { role: me.role || '' })
      return me
    },
    [refresh, loadAuthServiceFlag],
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
      // Whoever signed in through the new service signs out there.
      if (hasAuthV2Session()) await authV2Api.logout()
      else await authApi.logout()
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
      authServiceOn,
      authServiceReady,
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
      authServiceOn,
      authServiceReady,
      refresh,
      login,
      continueAuthV2Session,
      clearSessionExpired,
      logout,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
