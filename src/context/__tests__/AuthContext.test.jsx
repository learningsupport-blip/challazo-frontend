import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { useContext, useEffect } from 'react'
import { AuthContext, AuthProvider } from '../AuthContext'
import { PERMISSIONS, homePath } from '../../utils/access'
import { authApi } from '../../api/auth'
import { authV2Api } from '../../api/authV2'
import {
  ApiError,
  clearAuthV2Session,
  hasAuthV2Session,
  setAuthV2Token,
} from '../../api/client'

// Every API module is mocked: no test reaches a backend.
vi.mock('../../api/auth', () => ({
  authApi: {
    authMode: vi.fn(),
    me: vi.fn(),
    csrf: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
  },
}))
vi.mock('../../api/authV2', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    authV2Api: { login: vi.fn(), me: vi.fn(), logout: vi.fn() },
  }
})
vi.mock('../../lib/prefetch', () => ({ prefetchForRole: vi.fn() }))
vi.mock('../../lib/logrocket', () => ({ identifyUser: vi.fn(), trackEvent: vi.fn() }))

const STUDENT = { email: 'new@student.co', role: 'student', profile_completed: true }
const ADMIN = { email: 'admin@nxtwave.co.in', role: 'super_admin', profile_completed: true }

function apiError(status, code) {
  return new ApiError('Request failed', {
    status,
    data: { detail: { code, message: 'Request failed' } },
  })
}

// What the existing /auth/login returns for a wrong email or password.
function oldInvalid() {
  return new ApiError('Invalid email or password', {
    status: 401,
    data: { detail: 'Invalid email or password' },
  })
}

// The latest context value, for the tests to call login and logout on.
let ctx
function Probe() {
  const value = useContext(AuthContext)
  useEffect(() => {
    ctx = value
  })
  return <p>{value.loading ? 'loading' : value.user?.email || 'signed out'}</p>
}

async function renderProvider({ useAuthService }) {
  authApi.authMode.mockResolvedValue({ use_auth_service: useAuthService })
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  )
  await screen.findByText('signed out')
}

beforeEach(() => {
  vi.clearAllMocks()
  clearAuthV2Session()
  localStorage.clear()
  // Signed out on load.
  authApi.me.mockRejectedValue(apiError(401))
  authApi.csrf.mockResolvedValue({})
  authApi.login.mockResolvedValue({})
  authApi.logout.mockResolvedValue({})
  authV2Api.me.mockResolvedValue(STUDENT)
  authV2Api.logout.mockImplementation(async () => clearAuthV2Session())
})

describe('Auth context: switch off', () => {
  it('logs in with the existing login only', async () => {
    await renderProvider({ useAuthService: false })
    authApi.me.mockResolvedValue(ADMIN)

    await act(() => ctx.login({ email: ADMIN.email, password: 'secret1' }))

    expect(authApi.login).toHaveBeenCalledWith({ email: ADMIN.email, password: 'secret1' })
    expect(authV2Api.login).not.toHaveBeenCalled()
    expect(screen.getByText(ADMIN.email)).toBeInTheDocument()
    expect(ctx.authServiceOn).toBe(false)
  })

  it('tries the new service after invalid credentials and continues as a new-service session', async () => {
    await renderProvider({ useAuthService: false })
    authApi.login.mockRejectedValue(oldInvalid())
    authV2Api.login.mockImplementation(async () => {
      setAuthV2Token('abc')
      return { access_token: 'abc' }
    })

    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    expect(authApi.login).toHaveBeenCalledTimes(1)
    expect(authV2Api.login).toHaveBeenCalledWith({ email: STUDENT.email, password: 'secret1' })
    expect(authApi.login.mock.invocationCallOrder[0]).toBeLessThan(
      authV2Api.login.mock.invocationCallOrder[0],
    )
    expect(hasAuthV2Session()).toBe(true)
    expect(authV2Api.me).toHaveBeenCalled()
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it.each([
    [502, 'AUTH_SERVICE_UNAVAILABLE'],
    [503, 'AUTH_SERVICE_DISABLED'],
    [504, 'AUTH_SERVICE_TIMEOUT'],
    [401, 'INVALID_CREDENTIALS'],
    [403, 'AUTH_SERVICE_STUDENTS_ONLY'],
  ])('shows the original error when the new service also fails (%s %s)', async (status, code) => {
    await renderProvider({ useAuthService: false })
    const original = oldInvalid()
    authApi.login.mockRejectedValue(original)
    authV2Api.login.mockRejectedValue(apiError(status, code))

    await expect(ctx.login({ email: STUDENT.email, password: 'wrong' })).rejects.toBe(original)
    expect(original.message).toBe('Invalid email or password')
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })

  it('tries the new service when the existing login says the account lives there (404)', async () => {
    await renderProvider({ useAuthService: false })
    authApi.login.mockRejectedValue(apiError(404, 'ACCOUNT_NOT_FOUND'))
    authV2Api.login.mockImplementation(async () => {
      setAuthV2Token('abc')
      return { access_token: 'abc' }
    })

    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(hasAuthV2Session()).toBe(true)
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it('shows "Invalid email or password" when the new service also refuses after a 404', async () => {
    await renderProvider({ useAuthService: false })
    authApi.login.mockRejectedValue(apiError(404, 'ACCOUNT_NOT_FOUND'))
    authV2Api.login.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'))

    await expect(ctx.login({ email: STUDENT.email, password: 'wrong1' })).rejects.toMatchObject({
      status: 401,
      message: 'Invalid email or password',
    })
    expect(hasAuthV2Session()).toBe(false)
  })

  it('does not try the new service when the existing login fails for another reason', async () => {
    await renderProvider({ useAuthService: false })
    authApi.login.mockRejectedValue(apiError(500))

    await expect(ctx.login({ email: ADMIN.email, password: 'secret1' })).rejects.toMatchObject({
      status: 500,
    })
    expect(authV2Api.login).not.toHaveBeenCalled()
  })

  it('stays off when the flag cannot be read', async () => {
    authApi.authMode.mockRejectedValue(apiError(500))
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(ctx.authServiceReady).toBe(true))
    expect(ctx.authServiceOn).toBe(false)
  })

  it('reads the switch from /auth-mode', async () => {
    await renderProvider({ useAuthService: true })
    await waitFor(() => expect(ctx.authServiceReady).toBe(true))
    expect(authApi.authMode).toHaveBeenCalledTimes(1)
    expect(ctx.authServiceOn).toBe(true)
  })
})

describe('Auth context: switch on', () => {
  it('logs in through the new service and reads the user from it', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockImplementation(async () => {
      setAuthV2Token('abc')
      return { access_token: 'abc' }
    })

    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(authApi.login).not.toHaveBeenCalled()
    expect(authV2Api.me).toHaveBeenCalled()
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it('signs in with the Firebase account when the new service says students only', async () => {
    // Same email and password in both: the Super Admin's Firebase account wins.
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(403, 'AUTH_SERVICE_STUDENTS_ONLY'))
    authApi.me.mockResolvedValue(ADMIN)

    await act(() => ctx.login({ email: ADMIN.email, password: 'secret1' }))

    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(authApi.login).toHaveBeenCalledWith({ email: ADMIN.email, password: 'secret1' })
    expect(hasAuthV2Session()).toBe(false)
    expect(authApi.me).toHaveBeenCalled()
    expect(screen.getByText(ADMIN.email)).toBeInTheDocument()
  })

  it('falls back to the existing login on invalid credentials', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'))
    authApi.me.mockResolvedValue(ADMIN)

    await act(() => ctx.login({ email: ADMIN.email, password: 'secret1' }))

    expect(authApi.login).toHaveBeenCalledWith({ email: ADMIN.email, password: 'secret1' })
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText(ADMIN.email)).toBeInTheDocument()
  })

  it.each([
    [502, 'AUTH_SERVICE_UNAVAILABLE'],
    [503, 'AUTH_SERVICE_DISABLED'],
    [504, 'AUTH_SERVICE_TIMEOUT'],
    [404, undefined],
  ])('falls back when the new service cannot answer (%s %s)', async (status, code) => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(status, code))
    authApi.me.mockResolvedValue(ADMIN)

    await act(() => ctx.login({ email: ADMIN.email, password: 'secret1' }))

    expect(authApi.login).toHaveBeenCalledWith({ email: ADMIN.email, password: 'secret1' })
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText(ADMIN.email)).toBeInTheDocument()
  })

  it('keeps the order: new service first, then the existing login, and no second try', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'))
    const original = oldInvalid()
    authApi.login.mockRejectedValue(original)

    await expect(ctx.login({ email: STUDENT.email, password: 'wrong' })).rejects.toBe(original)
    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(authApi.login).toHaveBeenCalledTimes(1)
    expect(authV2Api.login.mock.invocationCallOrder[0]).toBeLessThan(
      authApi.login.mock.invocationCallOrder[0],
    )
  })

  it('shows "Invalid email or password", not "No account found", for a wrong password', async () => {
    // The auth service has the account and refuses the password; the existing
    // login then answers 404 ACCOUNT_NOT_FOUND because the account lives there.
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'))
    authApi.login.mockRejectedValue(apiError(404, 'ACCOUNT_NOT_FOUND'))

    await expect(ctx.login({ email: STUDENT.email, password: 'wrong1' })).rejects.toMatchObject({
      status: 401,
      message: 'Invalid email or password',
    })
    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(authApi.login).toHaveBeenCalledTimes(1)
    expect(hasAuthV2Session()).toBe(false)
  })

  it('continues a sign-up session: reads the user from /auth-v2/me', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.me.mockResolvedValue({ ...STUDENT, profile_completed: false })
    setAuthV2Token('abc')

    let me
    await act(async () => {
      me = await ctx.continueAuthV2Session({ ...STUDENT, user_id: 'u1', access_token: 'abc' })
    })

    expect(me).toEqual({ ...STUDENT, profile_completed: false })
    expect(authV2Api.me).toHaveBeenCalled()
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it('uses the sign-up response when /auth-v2/me cannot answer, instead of signing out', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.me.mockRejectedValue(apiError(502, 'AUTH_SERVICE_UNAVAILABLE'))
    setAuthV2Token('abc')

    let me
    await act(async () => {
      me = await ctx.continueAuthV2Session({
        user_id: 'u1',
        email: STUDENT.email,
        role: 'student',
        profile_completed: false,
        access_token: 'abc',
        token_type: 'Bearer',
        expires_in: 900,
        csrf_token: 'c1',
        message: 'Registration successful',
      })
    })

    expect(me).toEqual({
      id: 'u1',
      user_id: 'u1',
      email: STUDENT.email,
      role: 'student',
      profile_completed: false,
    })
    expect(hasAuthV2Session()).toBe(true)
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it('ends signed out when the new session itself is refused', async () => {
    await renderProvider({ useAuthService: true })
    setAuthV2Token('abc')
    // The client's refresh failed with 401 and cleared the session.
    authV2Api.me.mockImplementation(async () => {
      clearAuthV2Session()
      throw apiError(401, 'INVALID_TOKEN')
    })

    let me
    await act(async () => {
      me = await ctx.continueAuthV2Session({ ...STUDENT, access_token: 'abc' })
    })

    expect(me).toBeNull()
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })

  it('does not fall back for a disabled new-service account, and says so clearly', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(403, 'ACCOUNT_DISABLED'))

    await expect(ctx.login({ email: STUDENT.email, password: 'secret1' })).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
      message: 'This account is disabled. Contact your admin for help.',
    })
    expect(authApi.login).not.toHaveBeenCalled()
  })

  it('reads a new-service student from the auth service only, as before', async () => {
    await renderProvider({ useAuthService: true })
    authApi.me.mockClear()
    authV2Api.login.mockImplementation(async () => setAuthV2Token('abc'))

    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    expect(authV2Api.me).toHaveBeenCalled()
    expect(authApi.me).not.toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(true)
  })

  it('logs a new-service user out there, not on the existing logout', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockImplementation(async () => setAuthV2Token('abc'))
    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    await act(() => ctx.logout())

    expect(authV2Api.logout).toHaveBeenCalledTimes(1)
    expect(authApi.logout).not.toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })

  it('logs an existing-login user out on the existing logout', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(401, 'INVALID_CREDENTIALS'))
    authApi.me.mockResolvedValue(ADMIN)
    await act(() => ctx.login({ email: ADMIN.email, password: 'secret1' }))

    await act(() => ctx.logout())

    expect(authApi.logout).toHaveBeenCalledTimes(1)
    expect(authV2Api.logout).not.toHaveBeenCalled()
  })
})

describe('Auth context: staff on the new service', () => {
  // What the auth service's /me says about a staff user; Firestore (the
  // backend's /auth/me) owns role, permissions, approval and profile.
  const fromAuthService = (role, extra = {}) => ({ email: 'staff@nxtwave.co.in', role, ...extra })

  async function newServiceLogin(serviceUser, backendUser) {
    authV2Api.login.mockImplementation(async () => {
      setAuthV2Token('abc')
      return { access_token: 'abc' }
    })
    authV2Api.me.mockResolvedValue(serviceUser)
    authApi.me.mockResolvedValue(backendUser)
    await act(() => ctx.login({ email: backendUser.email, password: 'secret1' }))
  }

  it.each([
    ['an Admin', { email: 'admin@nxtwave.co.in', role: 'admin', profile_completed: true }, '/admin'],
    ['the Super Admin', ADMIN, '/super-admin'],
  ])('keeps %s on the new-service session', async (_label, backendUser, home) => {
    await renderProvider({ useAuthService: true })

    await newServiceLogin(fromAuthService(backendUser.role), backendUser)

    expect(authApi.login).not.toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(true)
    expect(ctx.user).toEqual(backendUser)
    expect(homePath(ctx.user).startsWith(home)).toBe(true)
  })

  it('takes a custom role user’s screens from the backend, not the auth service', async () => {
    await renderProvider({ useAuthService: true })
    const backendUser = {
      email: 'custom@nxtwave.co.in',
      role: 'custom',
      custom_role_name: 'Reviewer',
      permissions: [PERMISSIONS.SUBMISSIONS],
      profile_completed: true,
    }

    await newServiceLogin(fromAuthService('custom', { permissions: [] }), backendUser)

    expect(ctx.user.permissions).toEqual([PERMISSIONS.SUBMISSIONS])
    expect(homePath(ctx.user)).toMatch(/submissions/)
    expect(hasAuthV2Session()).toBe(true)
  })

  it('sends unfinished staff to the profile page', async () => {
    await renderProvider({ useAuthService: true })
    const backendUser = { email: 'new@nxtwave.co.in', role: 'admin', profile_completed: false }

    await newServiceLogin(fromAuthService('admin', { profile_completed: false }), backendUser)

    expect(homePath(ctx.user)).toBe('/complete-profile')
  })

  it('tells a pending evaluator to wait, with no fallback', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(403, 'EVALUATOR_PENDING'))

    await expect(ctx.login({ email: 'eval@x.co', password: 'secret1' })).rejects.toMatchObject({
      code: 'EVALUATOR_PENDING',
      message:
        'Your evaluator account is waiting for admin approval. You can sign in once it is approved.',
    })
    expect(authApi.login).not.toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(false)
  })

  it('switch off: tells a pending evaluator to wait after the existing login fails', async () => {
    await renderProvider({ useAuthService: false })
    authApi.login.mockRejectedValue(oldInvalid())
    authV2Api.login.mockRejectedValue(apiError(403, 'EVALUATOR_PENDING'))

    await expect(ctx.login({ email: 'eval@x.co', password: 'secret1' })).rejects.toMatchObject({
      code: 'EVALUATOR_PENDING',
      message: expect.stringMatching(/waiting for admin approval/),
    })
  })

  it('uses the existing login when the backend says the account is not linked', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockImplementation(async () => setAuthV2Token('abc'))
    authV2Api.me.mockResolvedValue(fromAuthService('admin'))
    authApi.me
      .mockRejectedValueOnce(apiError(409, 'AUTH_SERVICE_NOT_LINKED'))
      .mockResolvedValue(ADMIN)

    await act(() => ctx.login({ email: ADMIN.email, password: 'secret1' }))

    expect(authApi.login).toHaveBeenCalledWith({ email: ADMIN.email, password: 'secret1' })
    expect(authV2Api.login.mock.invocationCallOrder[0]).toBeLessThan(
      authApi.login.mock.invocationCallOrder[0],
    )
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText(ADMIN.email)).toBeInTheDocument()
  })

  it('switch off: shows the original error when the new-service account is not linked', async () => {
    await renderProvider({ useAuthService: false })
    const original = oldInvalid()
    authApi.login.mockRejectedValue(original)
    authV2Api.login.mockImplementation(async () => setAuthV2Token('abc'))
    authV2Api.me.mockResolvedValue(fromAuthService('admin'))
    authApi.me.mockRejectedValue(apiError(409, 'AUTH_SERVICE_NOT_LINKED'))

    await expect(ctx.login({ email: ADMIN.email, password: 'secret1' })).rejects.toBe(original)
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })

  it('drops an unlinked new-service session restored after a reload', async () => {
    setAuthV2Token('abc')
    authV2Api.me.mockResolvedValue(fromAuthService('admin'))
    authApi.me.mockRejectedValue(apiError(409, 'AUTH_SERVICE_NOT_LINKED'))

    await renderProvider({ useAuthService: true })

    expect(hasAuthV2Session()).toBe(false)
  })
})
