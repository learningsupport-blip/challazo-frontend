const BASE_URL = import.meta.env.VITE_API_BASE_URL || ''
const CSRF_COOKIE_NAME = 'csrf_token'
const CSRF_HEADER_NAME = 'X-CSRF-Token'
const CSRF_STORAGE_KEY = 'csrf_token'
const CSRF_BOOTSTRAP_PATH = '/auth/csrf'
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** In-memory copy; sessionStorage survives a tab refresh (cross-origin cookie is unreadable). */
let csrfTokenMemory = null

function readSessionCsrf() {
  try {
    return sessionStorage.getItem(CSRF_STORAGE_KEY)
  } catch {
    return null
  }
}

function writeSessionCsrf(token) {
  try {
    if (token) sessionStorage.setItem(CSRF_STORAGE_KEY, token)
    else sessionStorage.removeItem(CSRF_STORAGE_KEY)
  } catch {
    // Private mode / blocked storage — memory still works for this tab session.
  }
}

/** Read a browser-accessible cookie by its exact name (same-origin / localhost only). */
function getCookie(name) {
  if (typeof document === 'undefined') return null
  const prefix = `${encodeURIComponent(name)}=`
  const cookie = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))

  if (!cookie) return null

  try {
    return decodeURIComponent(cookie.slice(prefix.length))
  } catch {
    return cookie.slice(prefix.length)
  }
}

/**
 * Persist the CSRF token from login JSON or GET /auth/csrf.
 * Cross-origin SPAs cannot read the API-domain csrf_token cookie via document.cookie.
 */
export function setCsrfToken(token) {
  const value = token ? String(token) : null
  csrfTokenMemory = value
  writeSessionCsrf(value)
}

export function clearCsrfToken() {
  setCsrfToken(null)
}

export function getCsrfToken() {
  if (csrfTokenMemory) return csrfTokenMemory
  const stored = readSessionCsrf()
  if (stored) {
    csrfTokenMemory = stored
    return stored
  }
  return getCookie(CSRF_COOKIE_NAME)
}

csrfTokenMemory = readSessionCsrf()

/* ------------------------- New auth service session ------------------------ */

/**
 * The new auth service (reached through the backend at /auth-v2) answers login
 * and sign-up with an access token in the body, sent as "Authorization:
 * Bearer"; its refresh token is an httpOnly cookie. The access token stays in
 * memory only. A marker in localStorage says "this browser signed in through
 * the new service", so a reload gets a fresh token from /auth-v2/refresh.
 */
const AUTH_V2_REFRESH_PATH = '/auth-v2/refresh'
const AUTH_V2_MARKER_KEY = 'auth_v2_session'
/** Same code authV2.js exports; kept here so the client does not import its callers. */
const AUTH_SERVICE_NOT_LINKED = 'AUTH_SERVICE_NOT_LINKED'

let authV2Token = null
/** One refresh at a time: a dashboard's requests all 401 together. */
let authV2RefreshInFlight = null

function readAuthV2Marker() {
  try {
    return localStorage.getItem(AUTH_V2_MARKER_KEY) === '1'
  } catch {
    return false
  }
}

function writeAuthV2Marker(on) {
  try {
    if (on) localStorage.setItem(AUTH_V2_MARKER_KEY, '1')
    else localStorage.removeItem(AUTH_V2_MARKER_KEY)
  } catch {
    // Blocked storage: the in-memory token still works until a reload.
  }
}

/** True when the signed-in session (or the one to restore) is the new service's. */
export function hasAuthV2Session() {
  return Boolean(authV2Token) || readAuthV2Marker()
}

/** Keep the access token from a new-service login, sign-up, refresh or profile save. */
export function setAuthV2Token(token) {
  authV2Token = token ? String(token) : null
  writeAuthV2Marker(Boolean(authV2Token))
}

export function clearAuthV2Session() {
  authV2Token = null
  writeAuthV2Marker(false)
}

/**
 * Get a new access token with the refresh cookie. Resolves true when one came
 * back. A 401 means the refresh token is gone, so the session is cleared; any
 * other failure (offline, server error) keeps it for the next try.
 */
export function refreshAuthV2Session() {
  if (!authV2RefreshInFlight) {
    authV2RefreshInFlight = request(AUTH_V2_REFRESH_PATH, { method: 'POST', skipAuthRetry: true })
      .then((data) => {
        if (!data?.access_token) {
          clearAuthV2Session()
          return false
        }
        setAuthV2Token(data.access_token)
        return true
      })
      .catch((err) => {
        if (err?.status === 401) clearAuthV2Session()
        return false
      })
      .then((ok) => {
        authV2RefreshInFlight = null
        return ok
      })
  }
  return authV2RefreshInFlight
}

/** The Bearer header for a new-service session, unless the caller set one. */
function addAuthV2Header(headers) {
  if (!authV2Token) return
  if (Object.keys(headers).some((name) => name.toLowerCase() === 'authorization')) return
  headers.Authorization = `Bearer ${authV2Token}`
}

/* ------------------------------ Session expiry ---------------------------- */

/**
 * Signing out deliberately: the cookie is meant to be gone, so a 401 here is
 * the expected answer rather than a session dying under the user.
 */
const SIGN_OUT_PATHS = ['/auth/logout', '/auth-v2/logout']
const isSignOutPath = (path) => SIGN_OUT_PATHS.some((prefix) => path.startsWith(prefix))

const sessionExpiryHandlers = new Set()

/**
 * Subscribe to "a request that needed a live session came back 401".
 *
 * The session cookie carries a Firebase ID token that expires after an hour,
 * and the backend has no refresh flow — so a 401 is the *only* notice the SPA
 * ever gets that the user is signed out. Nothing pushes it; without this the
 * app keeps rendering a dashboard against an API refusing every call.
 *
 * Subscribers decide whether a given 401 matters: while logged out it is just
 * the answer to "am I logged in?" and must be ignored.
 *
 * @returns {() => void} unsubscribe
 */
export function onSessionExpired(handler) {
  sessionExpiryHandlers.add(handler)
  return () => sessionExpiryHandlers.delete(handler)
}

function notifySessionExpired(path) {
  sessionExpiryHandlers.forEach((handler) => {
    try {
      handler(path)
    } catch {
      // A listener that throws must not replace the caller's own API error.
    }
  })
}

/**
 * Re-fetch a CSRF token after the stored one is rejected. The GET response is
 * captured by `request` itself, so this only reports whether a token landed.
 */
async function refreshCsrfToken(signal) {
  const previous = getCsrfToken()
  try {
    await request(CSRF_BOOTSTRAP_PATH, { method: 'GET', signal })
  } catch {
    return false
  }
  const current = getCsrfToken()
  return Boolean(current) && current !== previous
}

/** Resolve a backend-provided relative media URL against the configured API origin. */
export function resolveApiUrl(path) {
  if (!path || /^(https?:|blob:|data:)/i.test(path)) return path || ''
  const base = BASE_URL.replace(/\/$/, '')
  const suffix = path.startsWith('/') ? path : `/${path}`
  return `${base}${suffix}`
}

/**
 * Error thrown for any non-2xx API response. Carries the HTTP status and the
 * best available human-readable message parsed from the response body.
 */
export class ApiError extends Error {
  constructor(message, { status, data } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
    this.code =
      data?.detail && typeof data.detail === 'object' && !Array.isArray(data.detail)
        ? data.detail.code
        : undefined
  }
}

/** Extract a readable message from a FastAPI / generic error payload. */
function extractMessage(data, fallback) {
  if (!data) return fallback
  if (typeof data === 'string') return data
  const { detail, message } = data
  if (typeof detail === 'string') return detail
  if (detail && typeof detail === 'object' && !Array.isArray(detail) && typeof detail.message === 'string') {
    return detail.message
  }
  if (Array.isArray(detail)) {
    // FastAPI validation errors: [{ loc, msg, type }]
    return detail
      .map((e) => {
        const field = Array.isArray(e.loc) ? e.loc[e.loc.length - 1] : ''
        return field ? `${field}: ${e.msg}` : e.msg
      })
      .filter(Boolean)
      .join(', ')
  }
  if (typeof message === 'string') return message
  return fallback
}

async function parseBody(res) {
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      return await res.json()
    } catch {
      return null
    }
  }
  const text = await res.text()
  return text || null
}

/**
 * Core request helper. Always sends cookies (credentials: 'include') so the
 * backend's HttpOnly session cookie is applied to authenticated requests.
 *
 * @param {string} path            API path beginning with '/'
 * @param {object} [options]
 * @param {string} [options.method]
 * @param {object} [options.body]  JSON body (ignored when `formData` is set)
 * @param {FormData} [options.formData]
 * @param {object} [options.headers]
 * @param {AbortSignal} [options.signal]
 * @param {boolean} [options.anonymous]  Public route: no cookie, no CSRF header, no session-expiry signal.
 * @param {boolean} [options.skipAuthRetry]  A 401 here is an answer, not an expired session: no
 *   new-service refresh and no session-expiry signal (login, sign-up, refresh itself).
 */
export async function request(path, options = {}) {
  const {
    method = 'GET',
    body,
    formData,
    headers = {},
    signal,
    isCsrfRetry = false,
    isAuthRetry = false,
    anonymous = false,
    skipAuthRetry = false,
  } = options
  const normalizedMethod = method.toUpperCase()

  const finalHeaders = { ...headers }
  if (!anonymous) addAuthV2Header(finalHeaders)
  let csrfHeaderSetByClient = false
  let payload

  // Double-submit CSRF: send X-CSRF-Token from login JSON / GET /auth/csrf
  // (sessionStorage + memory). Cookie fallback only works same-origin.
  if (
    !anonymous &&
    MUTATING_METHODS.has(normalizedMethod) &&
    !Object.keys(finalHeaders).some(
      (name) => name.toLowerCase() === CSRF_HEADER_NAME.toLowerCase(),
    )
  ) {
    const csrfToken = getCsrfToken()
    if (csrfToken) {
      finalHeaders[CSRF_HEADER_NAME] = csrfToken
      csrfHeaderSetByClient = true
    } else if (import.meta.env.DEV) {
      console.warn(
        `[api] ${normalizedMethod} ${path}: no CSRF token in memory/sessionStorage, ` +
          `so "${CSRF_HEADER_NAME}" was not set. If the backend requires CSRF this will 403. ` +
          'Store csrf_token from POST /auth/login or GET /auth/csrf — document.cookie is empty cross-origin.',
      )
    }
  }

  if (formData) {
    // Let the browser set the multipart boundary automatically.
    payload = formData
  } else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  let res
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: normalizedMethod,
      headers: finalHeaders,
      body: payload,
      credentials: anonymous ? 'omit' : 'include',
      signal,
    })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new ApiError(
      'Unable to reach the server. Please check your connection and that the backend is running.',
      { status: 0 },
    )
  }

  const data = await parseBody(res)

  if (!res.ok) {
    // A new-service access token is short-lived: get a fresh one with the
    // refresh cookie and replay once. Only a failed refresh means signed out.
    if (
      res.status === 401 &&
      !anonymous &&
      !skipAuthRetry &&
      !isAuthRetry &&
      hasAuthV2Session() &&
      (await refreshAuthV2Session())
    ) {
      return request(path, { ...options, isAuthRetry: true })
    }

    // 401 is the only shape an expired cookie ever takes — whether the backend
    // says "Not authenticated" (cookie gone) or "ID token has expired" (cookie
    // present, JWT stale). 403 is deliberately excluded: that is a CSRF or a
    // role check, and neither means the session is dead.
    if (res.status === 401 && !anonymous && !skipAuthRetry && !isSignOutPath(path)) {
      notifySessionExpired(path)
    }

    // A new-service staff session whose email belongs to a Firebase account
    // that is not linked to it yet: the backend refuses it on every call. Drop
    // it and sign out, so the next login uses the existing one.
    if (
      res.status === 409 &&
      !anonymous &&
      hasAuthV2Session() &&
      data?.detail?.code === AUTH_SERVICE_NOT_LINKED
    ) {
      clearAuthV2Session()
      notifySessionExpired(path)
    }

    let message = extractMessage(data, `Request failed (${res.status})`)

    // A stored token goes stale whenever the backend rotates its CSRF secret
    // — on staging, every redeploy. Re-bootstrap once and replay: a 403 means
    // the mutation never ran, so replaying cannot double-apply it. Only when
    // this client set the header; a caller-supplied one is left alone.
    if (
      res.status === 403 &&
      /csrf/i.test(String(message)) &&
      !isCsrfRetry &&
      csrfHeaderSetByClient &&
      !path.startsWith(CSRF_BOOTSTRAP_PATH) &&
      (await refreshCsrfToken(signal))
    ) {
      return request(path, { ...options, isCsrfRetry: true })
    }

    if (res.status === 403 && /csrf/i.test(String(message))) {
      const sent = Boolean(finalHeaders[CSRF_HEADER_NAME])
      message = sent
        ? `${message} (sent ${CSRF_HEADER_NAME}, but it did not match the ${CSRF_COOKIE_NAME} cookie)`
        : `${message} (no ${CSRF_HEADER_NAME} sent: save csrf_token from login or GET /auth/csrf)`
    }

    throw new ApiError(message, { status: res.status, data })
  }

  if (data && typeof data === 'object' && typeof data.csrf_token === 'string' && data.csrf_token) {
    setCsrfToken(data.csrf_token)
  }

  return data
}

/** The filename a Content-Disposition header names, or '' when it names none. */
function filenameFromDisposition(header) {
  if (!header) return ''
  // RFC 5987 form first (filename*=UTF-8''students%20x.csv), then the plain one.
  const encoded = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header)
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim())
    } catch {
      // Malformed escape — fall through to the plain form.
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header)
  return plain ? (plain[2] ?? plain[1]).trim() : ''
}

/**
 * GET a file and hand it to the browser as a download. Sends the session
 * cookie like `request`, and fails with the same ApiError (message parsed from
 * the error body) so callers report it the usual way.
 *
 * The saved name comes from Content-Disposition; cross-origin the backend must
 * list that header in Access-Control-Expose-Headers or the browser hides it
 * and `fallbackName` is used.
 *
 * @param {string} path
 * @param {object} [options]
 * @param {string} [options.fallbackName]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<string>} the filename the download was saved under
 */
export async function download(path, { fallbackName = 'download', signal } = {}) {
  const headers = {}
  addAuthV2Header(headers)
  let res
  try {
    res = await fetch(`${BASE_URL}${path}`, { method: 'GET', headers, credentials: 'include', signal })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new ApiError(
      'Unable to reach the server. Please check your connection and that the backend is running.',
      { status: 0 },
    )
  }

  if (!res.ok) {
    if (res.status === 401) notifySessionExpired(path)
    const data = await parseBody(res)
    throw new ApiError(extractMessage(data, `Request failed (${res.status})`), {
      status: res.status,
      data,
    })
  }

  const blob = await res.blob()
  const filename =
    filenameFromDisposition(res.headers.get('content-disposition')) || fallbackName

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  // Revoked a moment later: some browsers start reading the blob after click().
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return filename
}

export const api = {
  get: (path, options) => request(path, { ...options, method: 'GET' }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  delete: (path, options) => request(path, { ...options, method: 'DELETE' }),
  upload: (path, formData, options) => request(path, { ...options, method: 'POST', formData }),
}
