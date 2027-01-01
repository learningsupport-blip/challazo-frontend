import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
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
vi.mock('../../api/auth', () => ({ authApi: { me: vi.fn() } }))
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

function apiError(status, code, message = 'Request failed') {
  return new ApiError(message, { status, data: { detail: { code, message } } })
}

const UNAVAILABLE = "Sign-in isn't available right now. Try again in a few minutes."

// The latest context value, for the tests to call login and logout on.
let ctx
function Probe() {
  const value = useContext(AuthContext)
  useEffect(() => {
    ctx = value
  })
  return <p>{value.loading ? 'loading' : value.user?.email || 'signed out'}</p>
}

async function renderProvider(shown = 'signed out') {
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  )
  await screen.findByText(shown)
}

/** The auth service accepts the password and the client keeps the token. */
function loginSucceeds() {
  authV2Api.login.mockImplementation(async () => {
    setAuthV2Token('abc')
    return { access_token: 'abc' }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  clearAuthV2Session()
  localStorage.clear()
  authV2Api.me.mockResolvedValue(STUDENT)
  authV2Api.logout.mockImplementation(async () => clearAuthV2Session())
})

describe('Auth context: on load', () => {
  it('is signed out with no session in this browser, and calls nothing', async () => {
    await renderProvider()

    expect(authV2Api.me).not.toHaveBeenCalled()
    expect(authApi.me).not.toHaveBeenCalled()
    expect(ctx).not.toHaveProperty('authServiceOn')
    expect(ctx).not.toHaveProperty('authServiceReady')
  })

  it('restores a session after a reload', async () => {
    setAuthV2Token('abc')

    await renderProvider(STUDENT.email)

    expect(authV2Api.me).toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(true)
  })
})

describe('Auth context: login', () => {
  it('logs in through the auth service and reads a student from it only', async () => {
    await renderProvider()
    loginSucceeds()

    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    expect(authV2Api.login).toHaveBeenCalledWith({ email: STUDENT.email, password: 'secret1' })
    expect(authV2Api.me).toHaveBeenCalled()
    expect(authApi.me).not.toHaveBeenCalled()
    expect(hasAuthV2Session()).toBe(true)
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it('shows a wrong password as the auth service says it', async () => {
    await renderProvider()
    authV2Api.login.mockRejectedValue(
      apiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'),
    )

    await expect(ctx.login({ email: STUDENT.email, password: 'wrong1' })).rejects.toMatchObject({
      status: 401,
      message: 'Invalid email or password',
    })
    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })

  it.each([
    [502, 'AUTH_SERVICE_UNAVAILABLE'],
    [503, 'AUTH_SERVICE_DISABLED'],
    [504, 'AUTH_SERVICE_TIMEOUT'],
  ])('says sign-in is not available when the service cannot answer (%s %s)', async (status, code) => {
    await renderProvider()
    authV2Api.login.mockRejectedValue(apiError(status, code))

    await expect(ctx.login({ email: ADMIN.email, password: 'secret1' })).rejects.toMatchObject({
      status,
      code,
      message: UNAVAILABLE,
    })
    expect(authV2Api.login).toHaveBeenCalledTimes(1)
    expect(hasAuthV2Session()).toBe(false)
  })

  it('says so clearly for a disabled account', async () => {
    await renderProvider()
    authV2Api.login.mockRejectedValue(apiError(403, 'ACCOUNT_DISABLED'))

    await expect(ctx.login({ email: STUDENT.email, password: 'secret1' })).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
      message: 'This account is disabled. Contact your admin for help.',
    })
  })

  it('tells a pending evaluator to wait', async () => {
    await renderProvider()
    authV2Api.login.mockRejectedValue(apiError(403, 'EVALUATOR_PENDING'))

    await expect(ctx.login({ email: 'eval@x.co', password: 'secret1' })).rejects.toMatchObject({
      code: 'EVALUATOR_PENDING',
      message:
        'Your evaluator account is waiting for admin approval. You can sign in once it is approved.',
    })
    expect(hasAuthV2Session()).toBe(false)
  })
})

describe('Auth context: staff', () => {
  // What the auth service's /me says about a staff user; Firestore (the
  // backend's /auth/me) owns role, permissions, approval and profile.
  const fromAuthService = (role, extra = {}) => ({ email: 'staff@nxtwave.co.in', role, ...extra })

  async function staffLogin(serviceUser, backendUser) {
    loginSucceeds()
    authV2Api.me.mockResolvedValue(serviceUser)
    authApi.me.mockResolvedValue(backendUser)
    await act(() => ctx.login({ email: backendUser.email, password: 'secret1' }))
  }

  it.each([
    ['an Admin', { email: 'admin@nxtwave.co.in', role: 'admin', profile_completed: true }, '/admin'],
    ['the Super Admin', ADMIN, '/super-admin'],
  ])('signs in %s with the user from the backend', async (_label, backendUser, home) => {
    await renderProvider()

    await staffLogin(fromAuthService(backendUser.role), backendUser)

    expect(hasAuthV2Session()).toBe(true)
    expect(ctx.user).toEqual(backendUser)
    expect(homePath(ctx.user).startsWith(home)).toBe(true)
  })

  it('takes a custom role user’s screens from the backend, not the auth service', async () => {
    await renderProvider()
    const backendUser = {
      email: 'custom@nxtwave.co.in',
      role: 'custom',
      custom_role_name: 'Reviewer',
      permissions: [PERMISSIONS.SUBMISSIONS],
      profile_completed: true,
    }

    await staffLogin(fromAuthService('custom', { permissions: [] }), backendUser)

    expect(ctx.user.permissions).toEqual([PERMISSIONS.SUBMISSIONS])
    expect(homePath(ctx.user)).toMatch(/submissions/)
  })

  it('takes verification_due from the auth service for staff', async () => {
    await renderProvider()
    const backendUser = {
      email: 'admin@nxtwave.co.in',
      role: 'admin',
      permissions: [PERMISSIONS.SUBMISSIONS],
      profile_completed: true,
      // An old backend value must not win.
      verification_due: { email: false, mobile: false },
    }

    await staffLogin(
      fromAuthService('admin', { verification_due: { email: true, mobile: false } }),
      backendUser,
    )

    expect(ctx.user.verification_due).toEqual({ email: true, mobile: false })
    // The rest still comes from the backend.
    expect(ctx.user.permissions).toEqual([PERMISSIONS.SUBMISSIONS])
  })

  it('keeps verification_due on a student from the auth service', async () => {
    setAuthV2Token('abc')
    authV2Api.me.mockResolvedValue({ ...STUDENT, verification_due: { email: true, mobile: false } })

    await renderProvider(STUDENT.email)

    expect(ctx.user.verification_due).toEqual({ email: true, mobile: false })
    expect(authApi.me).not.toHaveBeenCalled()
  })

  it('sends unfinished staff to the profile page', async () => {
    await renderProvider()
    const backendUser = { email: 'new@nxtwave.co.in', role: 'admin', profile_completed: false }

    await staffLogin(fromAuthService('admin', { profile_completed: false }), backendUser)

    expect(homePath(ctx.user)).toBe('/complete-profile')
  })
})

describe('Auth context: after sign-up or a profile save', () => {
  it('continues the session: reads the user from /auth-v2/me', async () => {
    await renderProvider()
    authV2Api.me.mockResolvedValue({ ...STUDENT, profile_completed: false })
    setAuthV2Token('abc')

    let me
    await act(async () => {
      me = await ctx.continueAuthV2Session({ ...STUDENT, user_id: 'u1', access_token: 'abc' })
    })

    expect(me).toEqual({ ...STUDENT, profile_completed: false })
    expect(screen.getByText(STUDENT.email)).toBeInTheDocument()
  })

  it('uses the response when /auth-v2/me cannot answer, instead of signing out', async () => {
    await renderProvider()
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

  it('ends signed out when the session itself is refused', async () => {
    await renderProvider()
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
})

describe('Auth context: logout', () => {
  it('signs out on the auth service', async () => {
    await renderProvider()
    loginSucceeds()
    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))

    await act(() => ctx.logout())

    expect(authV2Api.logout).toHaveBeenCalledTimes(1)
    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })

  it('still signs out here when the logout call fails', async () => {
    await renderProvider()
    loginSucceeds()
    await act(() => ctx.login({ email: STUDENT.email, password: 'secret1' }))
    authV2Api.logout.mockRejectedValue(apiError(502, 'AUTH_SERVICE_UNAVAILABLE'))

    await act(() => ctx.logout().catch(() => {}))

    expect(hasAuthV2Session()).toBe(false)
    expect(screen.getByText('signed out')).toBeInTheDocument()
  })
})
