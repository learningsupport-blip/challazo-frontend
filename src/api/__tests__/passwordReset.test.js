import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RESET_SERVICE, startPasswordReset } from '../passwordReset'
import { authApi } from '../auth'
import { authV2Api } from '../authV2'

// Both systems are mocked: no test reaches a backend.
vi.mock('../auth', () => ({ authApi: { forgotPasswordStart: vi.fn() } }))
vi.mock('../authV2', () => ({ authV2Api: { forgotPasswordStart: vi.fn() } }))

/** A rejected API call shaped like ApiError. */
function apiError(status, code) {
  return Object.assign(new Error(code || `Request failed (${status})`), {
    status,
    code,
    data: { detail: code ? { code, message: code } : 'error' },
  })
}

const EMAIL = 'asha@example.com'
const OLD_STARTED = { session_id: 'old-1', mobile_number: '+919876543210', mobile_last4: '3210' }
const NEW_STARTED = { session_id: 'new-1' }
const notFound = () => apiError(404, 'ACCOUNT_NOT_FOUND')

beforeEach(() => {
  vi.clearAllMocks()
})

describe('startPasswordReset: switch on', () => {
  it('uses the new service when it knows the email', async () => {
    authV2Api.forgotPasswordStart.mockResolvedValue(NEW_STARTED)

    await expect(startPasswordReset(EMAIL, { authServiceOn: true })).resolves.toEqual({
      service: RESET_SERVICE.NEW,
      data: NEW_STARTED,
    })
    expect(authV2Api.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
    expect(authApi.forgotPasswordStart).not.toHaveBeenCalled()
  })

  it.each([
    ['ACCOUNT_NOT_FOUND', notFound()],
    ['502', apiError(502, 'AUTH_SERVICE_UNAVAILABLE')],
    ['503', apiError(503, 'AUTH_SERVICE_DISABLED')],
    ['504', apiError(504, 'AUTH_SERVICE_TIMEOUT')],
  ])('uses the existing reset after %s from the new service', async (_label, err) => {
    authV2Api.forgotPasswordStart.mockRejectedValue(err)
    authApi.forgotPasswordStart.mockResolvedValue(OLD_STARTED)

    await expect(startPasswordReset(EMAIL, { authServiceOn: true })).resolves.toEqual({
      service: RESET_SERVICE.OLD,
      data: OLD_STARTED,
    })
    expect(authApi.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
  })

  it('shows the existing reset error when neither knows the email', async () => {
    authV2Api.forgotPasswordStart.mockRejectedValue(notFound())
    const original = notFound()
    authApi.forgotPasswordStart.mockRejectedValue(original)

    await expect(startPasswordReset(EMAIL, { authServiceOn: true })).rejects.toBe(original)
  })

  it('shows any other new-service error as it is', async () => {
    const limited = apiError(429, 'RATE_LIMITED')
    authV2Api.forgotPasswordStart.mockRejectedValue(limited)

    await expect(startPasswordReset(EMAIL, { authServiceOn: true })).rejects.toBe(limited)
    expect(authApi.forgotPasswordStart).not.toHaveBeenCalled()
  })
})

describe('startPasswordReset: switch off', () => {
  it('uses the existing reset only, as before', async () => {
    authApi.forgotPasswordStart.mockResolvedValue(OLD_STARTED)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).resolves.toEqual({
      service: RESET_SERVICE.OLD,
      data: OLD_STARTED,
    })
    expect(authV2Api.forgotPasswordStart).not.toHaveBeenCalled()
  })

  it('tries the new service when the existing reset does not know the email', async () => {
    authApi.forgotPasswordStart.mockRejectedValue(notFound())
    authV2Api.forgotPasswordStart.mockResolvedValue(NEW_STARTED)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).resolves.toEqual({
      service: RESET_SERVICE.NEW,
      data: NEW_STARTED,
    })
    expect(authApi.forgotPasswordStart.mock.invocationCallOrder[0]).toBeLessThan(
      authV2Api.forgotPasswordStart.mock.invocationCallOrder[0],
    )
  })

  it.each([
    ['ACCOUNT_NOT_FOUND', notFound()],
    ['502', apiError(502, 'AUTH_SERVICE_UNAVAILABLE')],
    ['503', apiError(503, 'AUTH_SERVICE_DISABLED')],
    ['504', apiError(504, 'AUTH_SERVICE_TIMEOUT')],
  ])('shows the existing reset error after %s from the new service', async (_label, err) => {
    const original = notFound()
    authApi.forgotPasswordStart.mockRejectedValue(original)
    authV2Api.forgotPasswordStart.mockRejectedValue(err)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).rejects.toBe(original)
  })

  it('does not try the new service for other existing-reset errors', async () => {
    const noPhone = apiError(400, 'PHONE_NOT_ON_FILE')
    authApi.forgotPasswordStart.mockRejectedValue(noPhone)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).rejects.toBe(noPhone)
    expect(authV2Api.forgotPasswordStart).not.toHaveBeenCalled()
  })
})
