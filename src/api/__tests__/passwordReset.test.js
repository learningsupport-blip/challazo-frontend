import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RESET_SERVICE,
  newServiceResetMessage,
  resetErrorMessage,
  startPasswordReset,
} from '../passwordReset'
import { authApi } from '../auth'
import { authV2Api } from '../authV2'

// Both systems are mocked: no test reaches a backend.
vi.mock('../auth', () => ({ authApi: { forgotPasswordStart: vi.fn() } }))
vi.mock('../authV2', () => ({ authV2Api: { forgotPasswordStart: vi.fn() } }))

/** A rejected API call shaped like ApiError. */
function apiError(status, code, message = code) {
  return Object.assign(new Error(message || `Request failed (${status})`), {
    status,
    code,
    data: { detail: code ? { code, message } : 'error' },
  })
}

const EMAIL = 'asha@example.com'
const OLD_STARTED = { session_id: 'old-1', mobile_number: '+919876543210', mobile_last4: '3210' }
const NEW_STARTED = { session_id: 'new-1', message: 'Verification code sent to your email' }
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

  it.each([
    ['403 ACCOUNT_DISABLED', () => apiError(403, 'ACCOUNT_DISABLED')],
    ['429 RESEND_COOLDOWN', () => apiError(429, 'RESEND_COOLDOWN')],
    ['429 RATE_LIMITED', () => apiError(429, 'RATE_LIMITED')],
  ])('shows %s from the new service, with no fallback', async (_label, make) => {
    const err = make()
    authV2Api.forgotPasswordStart.mockRejectedValue(err)

    await expect(startPasswordReset(EMAIL, { authServiceOn: true })).rejects.toBe(err)
    expect(err.resetService).toBe(RESET_SERVICE.NEW)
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

  it.each([
    ['403 ACCOUNT_DISABLED', () => apiError(403, 'ACCOUNT_DISABLED')],
    ['429 RATE_LIMITED', () => apiError(429, 'RATE_LIMITED')],
  ])('shows %s from the new service for an account only it has', async (_label, make) => {
    const err = make()
    authApi.forgotPasswordStart.mockRejectedValue(notFound())
    authV2Api.forgotPasswordStart.mockRejectedValue(err)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).rejects.toBe(err)
  })

  it('tries the new service when the existing account has no mobile number on file', async () => {
    authApi.forgotPasswordStart.mockRejectedValue(apiError(400, 'PHONE_NOT_ON_FILE'))
    authV2Api.forgotPasswordStart.mockResolvedValue(NEW_STARTED)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).resolves.toEqual({
      service: RESET_SERVICE.NEW,
      data: NEW_STARTED,
    })
    expect(authV2Api.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
  })

  it.each([
    ['ACCOUNT_NOT_FOUND', notFound()],
    ['502', apiError(502, 'AUTH_SERVICE_UNAVAILABLE')],
    ['503', apiError(503, 'AUTH_SERVICE_DISABLED')],
    ['504', apiError(504, 'AUTH_SERVICE_TIMEOUT')],
  ])('shows the no-mobile error after %s from the new service', async (_label, err) => {
    const noPhone = apiError(400, 'PHONE_NOT_ON_FILE')
    authApi.forgotPasswordStart.mockRejectedValue(noPhone)
    authV2Api.forgotPasswordStart.mockRejectedValue(err)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).rejects.toBe(noPhone)
    expect(resetErrorMessage(noPhone)).toBe(
      'This account has no mobile number on file, so it cannot be reset here. Contact support.',
    )
  })

  it('does not try the new service for other existing-reset errors', async () => {
    const limited = apiError(429, 'RATE_LIMITED')
    authApi.forgotPasswordStart.mockRejectedValue(limited)

    await expect(startPasswordReset(EMAIL, { authServiceOn: false })).rejects.toBe(limited)
    expect(authV2Api.forgotPasswordStart).not.toHaveBeenCalled()
  })
})

describe('reset error messages', () => {
  const fromNew = (err) => Object.assign(err, { resetService: RESET_SERVICE.NEW })

  it('words the new service limits and a disabled account', () => {
    expect(
      newServiceResetMessage(
        apiError(429, 'RESEND_COOLDOWN', 'Wait 42 seconds before requesting another code'),
      ),
    ).toBe('A code was sent to this email less than a minute ago. Wait 42 seconds and try again.')
    expect(newServiceResetMessage(apiError(429, 'RATE_LIMITED'))).toBe(
      'Too many codes for this email. You can ask for 5 codes an hour, so try again later.',
    )
    expect(newServiceResetMessage(apiError(403, 'ACCOUNT_DISABLED'))).toBe(
      'This account is disabled, so its password cannot be reset. Contact support.',
    )
    expect(newServiceResetMessage(apiError(403, 'NOT_VERIFIED'))).toBe(
      'Verify your email before setting a new password.',
    )
  })

  it('keeps the existing reset wording for its own errors', () => {
    const cooldown = apiError(429, 'RESEND_COOLDOWN', 'Wait 42 seconds before requesting another code')
    expect(resetErrorMessage(cooldown)).toBe(
      'A code was sent a moment ago. Wait for the timer before requesting another.',
    )
    expect(resetErrorMessage(fromNew(apiError(429, 'RATE_LIMITED')))).toMatch(/5 codes an hour/)
  })
})
