import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  api,
  clearAuthV2Session,
  hasAuthV2Session,
  onSessionExpired,
  setAuthV2Token,
} from '../client'
import { authV2Api, withLoginMessage } from '../authV2'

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

describe('authV2Api.changePassword', () => {
  const BODY = { current_password: 'old1pass', new_password: 'new1pass', confirm_new_password: 'new1pass' }

  it('posts to /auth-v2/change-password with the Bearer token', async () => {
    setAuthV2Token('t1')
    fetchMock.mockResolvedValueOnce(json({ message: 'Password changed successfully. Please log in again.' }))

    await authV2Api.changePassword(BODY)

    expect(fetchMock.mock.calls[0][0]).toMatch(/\/auth-v2\/change-password$/)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(BODY)
    expect(headerOf(fetchMock.mock.calls[0], 'Authorization')).toBe('Bearer t1')
  })

  it('treats a wrong current password as an answer: no refresh, no sign-out', async () => {
    setAuthV2Token('t1')
    const expired = vi.fn()
    const unsubscribe = onSessionExpired(expired)
    fetchMock.mockResolvedValueOnce(
      json({ detail: { code: 'CURRENT_PASSWORD_INCORRECT', message: 'Current password is incorrect' } }, 401),
    )

    await expect(authV2Api.changePassword(BODY)).rejects.toMatchObject({
      status: 401,
      code: 'CURRENT_PASSWORD_INCORRECT',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(expired).not.toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(true)
    unsubscribe()
  })

  it('gets a new token and tries once more when the old one ran out', async () => {
    setAuthV2Token('old')
    fetchMock
      .mockResolvedValueOnce(json({ detail: { code: 'INVALID_TOKEN' } }, 401))
      .mockResolvedValueOnce(json({ access_token: 'new' }))
      .mockResolvedValueOnce(json({ message: 'Password changed' }))

    await expect(authV2Api.changePassword(BODY)).resolves.toEqual({ message: 'Password changed' })

    expect(fetchMock.mock.calls[1][0]).toMatch(/\/auth-v2\/refresh$/)
    expect(headerOf(fetchMock.mock.calls[2], 'Authorization')).toBe('Bearer new')
  })
})

describe('withLoginMessage', () => {
  const UNAVAILABLE = "Sign-in isn't available right now. Try again in a few minutes."
  it.each([
    ['AUTH_SERVICE_UNAVAILABLE', UNAVAILABLE],
    ['AUTH_SERVICE_DISABLED', UNAVAILABLE],
    ['AUTH_SERVICE_TIMEOUT', UNAVAILABLE],
    ['AUTH_SERVICE_NOT_LINKED', "This account isn't ready to sign in yet. Contact your admin."],
    ['ACCOUNT_DISABLED', 'This account is disabled. Contact your admin for help.'],
    ['EVALUATOR_PENDING', expect.stringMatching(/waiting for admin approval/)],
  ])('%s', (code, message) => {
    expect(withLoginMessage(Object.assign(new Error('raw'), { code }))).toMatchObject({ message })
  })

  it('leaves a wrong password as the service said it', () => {
    const err = Object.assign(new Error('Invalid email or password'), {
      code: 'INVALID_CREDENTIALS',
    })
    expect(withLoginMessage(err).message).toBe('Invalid email or password')
  })
})
