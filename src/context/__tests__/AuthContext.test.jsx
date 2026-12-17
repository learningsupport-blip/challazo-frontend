import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { useContext, useEffect } from 'react'
import { AuthContext, AuthProvider } from '../AuthContext'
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

  it('does not fall back for a disabled new-service account', async () => {
    await renderProvider({ useAuthService: true })
    authV2Api.login.mockRejectedValue(apiError(403, 'ACCOUNT_DISABLED'))

    await expect(ctx.login({ email: STUDENT.email, password: 'secret1' })).rejects.toMatchObject({
      code: 'ACCOUNT_DISABLED',
    })
    expect(authApi.login).not.toHaveBeenCalled()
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
