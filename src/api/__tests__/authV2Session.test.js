import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  api,
  clearAuthV2Session,
  hasAuthV2Session,
  onSessionExpired,
  setAuthV2Token,
} from '../client'
import { authV2Api, shouldUseOldLogin } from '../authV2'

// fetch is mocked: no test reaches a server.
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const headerOf = (call, name) => {
  const headers = call[1]?.headers || {}
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase())
  return key ? headers[key] : undefined
}

let fetchMock

beforeEach(() => {
  clearAuthV2Session()
  localStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('API client: switch off (no new-service session)', () => {
  it('sends no Authorization header, as before', async () => {
    fetchMock.mockResolvedValue(json({ ok: true }))
    await api.get('/hackathons')
    expect(headerOf(fetchMock.mock.calls[0], 'Authorization')).toBeUndefined()
    expect(hasAuthV2Session()).toBe(false)
  })

  it('does not try a refresh on a 401', async () => {
    fetchMock.mockResolvedValue(json({ detail: 'Not authenticated' }, 401))
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('API client: new-service session', () => {
  it('sends the access token as Bearer', async () => {
    setAuthV2Token('token-1')
    fetchMock.mockResolvedValue(json({ ok: true }))
    await api.get('/hackathons')
    expect(headerOf(fetchMock.mock.calls[0], 'Authorization')).toBe('Bearer token-1')
  })

  it('refreshes once on a 401 and replays with the new token', async () => {
    setAuthV2Token('old')
    fetchMock
      .mockResolvedValueOnce(json({ detail: 'expired' }, 401))
      .mockResolvedValueOnce(json({ access_token: 'new' }))
      .mockResolvedValueOnce(json({ id: 'h1' }))

    await expect(api.get('/hackathons/h1')).resolves.toEqual({ id: 'h1' })

    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/auth-v2\/refresh$/)
    expect(fetchMock.mock.calls[1][1].method).toBe('POST')
    expect(headerOf(fetchMock.mock.calls[2], 'Authorization')).toBe('Bearer new')
  })

  it('shares one refresh between requests that fail together', async () => {
    setAuthV2Token('old')
    fetchMock.mockImplementation((url) => {
      if (String(url).endsWith('/auth-v2/refresh')) return Promise.resolve(json({ access_token: 'new' }))
      return Promise.resolve(
        fetchMock.mock.calls.filter(([u]) => u === url).length === 1
          ? json({ detail: 'expired' }, 401)
          : json({ ok: true }),
      )
    })

    await Promise.all([api.get('/a'), api.get('/b')])

    const refreshes = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth-v2/refresh'))
    expect(refreshes).toHaveLength(1)
  })

  it('signs out when the refresh is refused', async () => {
    setAuthV2Token('old')
    const expired = vi.fn()
    const unsubscribe = onSessionExpired(expired)
    fetchMock
      .mockResolvedValueOnce(json({ detail: 'expired' }, 401))
      .mockResolvedValueOnce(json({ detail: { code: 'INVALID_REFRESH_TOKEN' } }, 401))

    await expect(api.get('/hackathons')).rejects.toMatchObject({ status: 401 })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(hasAuthV2Session()).toBe(false)
    expect(expired).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('drops the session and signs out when the backend says it is not linked', async () => {
    setAuthV2Token('abc')
    const expired = vi.fn()
    const unsubscribe = onSessionExpired(expired)
    fetchMock.mockResolvedValueOnce(
      json({ detail: { code: 'AUTH_SERVICE_NOT_LINKED', message: 'Not linked' } }, 409),
    )

    await expect(api.get('/admin/overview')).rejects.toMatchObject({
      status: 409,
      code: 'AUTH_SERVICE_NOT_LINKED',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(hasAuthV2Session()).toBe(false)
    expect(expired).toHaveBeenCalledTimes(1)
    unsubscribe()
  })

  it('leaves the session alone on any other 409', async () => {
    setAuthV2Token('abc')
    fetchMock.mockResolvedValueOnce(json({ detail: { code: 'EMAIL_TAKEN' } }, 409))

    await expect(api.post('/admin/access/users', {})).rejects.toMatchObject({ status: 409 })
    expect(hasAuthV2Session()).toBe(true)
  })

  it('restores the session after a reload from the stored marker', async () => {
    // A reload keeps the marker but loses the in-memory token.
    localStorage.setItem('auth_v2_session', '1')
    fetchMock
      .mockResolvedValueOnce(json({ detail: 'Not authenticated' }, 401))
      .mockResolvedValueOnce(json({ access_token: 'fresh' }))
      .mockResolvedValueOnce(json({ email: 'a@b.co' }))

    await expect(authV2Api.me()).resolves.toEqual({ email: 'a@b.co' })
    expect(headerOf(fetchMock.mock.calls[2], 'Authorization')).toBe('Bearer fresh')
  })
})

describe('authV2Api', () => {
  it('keeps the token from login and calls the /auth-v2 path', async () => {
    fetchMock.mockResolvedValue(json({ role: 'student', access_token: 'abc' }))
    await authV2Api.login({ email: 'a@b.co', password: 'secret1' })
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/auth-v2\/login$/)
    expect(hasAuthV2Session()).toBe(true)
  })

  it('calls /auth-v2/<path>, with no extra /auth (the backend adds it)', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ session_id: 's' })))
    const calls = [
      [() => authV2Api.registerStart({ email: 'a@b.co' }), '/auth-v2/register/start'],
      [() => authV2Api.sendEmailOtp({ session_id: 's', email: 'a@b.co' }), '/auth-v2/email/send-otp'],
      [() => authV2Api.verifyEmailOtp({ session_id: 's', code: '1' }), '/auth-v2/email/verify-otp'],
      [() => authV2Api.registerComplete({ session_id: 's' }), '/auth-v2/register/complete'],
      [() => authV2Api.login({ email: 'a@b.co', password: 'x' }), '/auth-v2/login'],
      [() => authV2Api.me(), '/auth-v2/me'],
      [() => authV2Api.studentProfileStart({ mobile_number: '1' }), '/auth-v2/student-profile/start'],
      [
        () => authV2Api.studentProfileComplete({ session_id: 's' }),
        '/auth-v2/student-profile/complete',
      ],
      [() => authV2Api.logout(), '/auth-v2/logout'],
    ]
    for (const [call] of calls) await call()
    const paths = fetchMock.mock.calls.map(([url]) => new URL(url, 'http://x').pathname)
    expect(paths).toEqual(calls.map(([, path]) => path))
  })

  it('does not refresh on a wrong password', async () => {
    fetchMock.mockResolvedValue(
      json({ detail: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } }, 401),
    )
    await expect(authV2Api.login({ email: 'a@b.co', password: 'nope12' })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('clears the session on logout, even when the call fails', async () => {
    setAuthV2Token('abc')
    fetchMock.mockResolvedValue(json({ detail: 'down' }, 503))
    await expect(authV2Api.logout()).rejects.toBeTruthy()
    expect(hasAuthV2Session()).toBe(false)
  })

  it('keeps the new token from the student profile save', async () => {
    setAuthV2Token('before')
    fetchMock.mockResolvedValueOnce(json({ profile_completed: true, access_token: 'after' }))
    fetchMock.mockResolvedValueOnce(json({ ok: true }))
    await authV2Api.studentProfileComplete({ session_id: 's', mobile_number: '9876543210' })
    await api.get('/hackathons')
    expect(headerOf(fetchMock.mock.calls[1], 'Authorization')).toBe('Bearer after')
  })
})

describe('shouldUseOldLogin', () => {
  it.each([
    ['wrong email or password', { code: 'INVALID_CREDENTIALS', status: 401 }, true],
    ['service unreachable', { status: 0 }, true],
    ['proxy not deployed', { status: 404 }, true],
    ['server error', { status: 502 }, true],
    ['auth service unavailable', { code: 'AUTH_SERVICE_UNAVAILABLE', status: 502 }, true],
    ['auth service disabled', { code: 'AUTH_SERVICE_DISABLED', status: 503 }, true],
    ['auth service timeout', { code: 'AUTH_SERVICE_TIMEOUT', status: 504 }, true],
    ['not a student account', { code: 'AUTH_SERVICE_STUDENTS_ONLY', status: 403 }, true],
    ['not linked to its Firebase account', { code: 'AUTH_SERVICE_NOT_LINKED', status: 409 }, true],
    ['account disabled', { code: 'ACCOUNT_DISABLED', status: 403 }, false],
    ['evaluator pending', { code: 'EVALUATOR_PENDING', status: 403 }, false],
    ['bad request', { status: 422 }, false],
  ])('%s → %s', (_, err, expected) => {
    expect(shouldUseOldLogin(err)).toBe(expected)
  })
})
