import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import ForgotPasswordPage from '../ForgotPasswordPage'
import { authApi } from '../../../api/auth'
import { authV2Api } from '../../../api/authV2'

// Every API module the page touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    authApi: { registerStart: vi.fn(), sendEmailOtp: vi.fn(), verifyEmailOtp: vi.fn() },
  }
})
vi.mock('../../../api/authV2', () => ({
  authV2Api: {
    forgotPasswordStart: vi.fn(),
    forgotPasswordReset: vi.fn(),
    sendEmailOtp: vi.fn(),
    verifyEmailOtp: vi.fn(),
  },
}))
vi.mock('../../../api/client', () => ({
  api: {},
  setCsrfToken: vi.fn(),
  clearCsrfToken: vi.fn(),
}))
// The verification hook still imports Firebase (for the pages that have a
// mobile step); this page never uses it.
vi.mock('../../../lib/firebase', () => ({ getFirebaseAuth: vi.fn(() => ({})) }))
vi.mock('../../../lib/firebasePhone', () => ({
  RECAPTCHA_CONTAINER_ID: 'recaptcha-container',
  clearRecaptcha: vi.fn(),
  createRecaptcha: vi.fn(async () => ({})),
  firebaseCodeMessage: vi.fn(() => 'code error'),
  firebasePhoneMessage: vi.fn(() => 'phone error'),
}))
vi.mock('firebase/auth', () => ({ signInWithPhoneNumber: vi.fn(), signOut: vi.fn() }))

const auth = {
  sessionExpired: false,
  // Like the context: drops the expiry notice.
  clearSessionExpired: vi.fn(() => {
    auth.sessionExpired = false
  }),
}
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

const EMAIL = 'asha@example.com'
// What the auth service's start answers: it has already emailed the code.
const STARTED = { session_id: 'reset-1', message: 'Verification code sent to your email' }

function apiError(status, code, message = code) {
  return Object.assign(new Error(message || `Request failed (${status})`), {
    status,
    code,
    data: { detail: code ? { code, message } : 'error' },
  })
}

function LoginStub() {
  const location = useLocation()
  return (
    <>
      {auth.sessionExpired && <p>Your session expired</p>}
      <p>Login page: {location.state?.message}</p>
    </>
  )
}

function renderPage() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/forgot-password']}>
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/login" element={<LoginStub />} />
      </Routes>
    </MemoryRouter>,
  )
  return user
}

async function submitEmail(user) {
  await user.type(screen.getByRole('textbox', { name: /^Email/ }), EMAIL)
  await user.click(screen.getByRole('button', { name: 'Continue' }))
}

async function confirmEmailCode(user) {
  await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: /^Confirm/ }))
  await screen.findByText('Verified')
}

async function setNewPassword(user) {
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await user.type(await screen.findByLabelText(/^Password\W*$/), 'secret123')
  await user.type(screen.getByLabelText(/^Confirm password/), 'secret123')
  await user.click(screen.getByRole('button', { name: 'Reset password' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  // Arrived here from an expired session: login would show that notice.
  auth.sessionExpired = true
  authV2Api.forgotPasswordStart.mockResolvedValue(STARTED)
  authV2Api.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authV2Api.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.forgotPasswordReset.mockResolvedValue({
    email: EMAIL,
    message: 'Password reset successfully. Please log in.',
  })
})

describe('Forgot password', () => {
  it('resets on the auth service with the email code only, then goes to login', async () => {
    const user = renderPage()
    expect(screen.getByText('Enter the email on your account. We will send a code to it.')).toBeInTheDocument()
    await submitEmail(user)

    // start emailed the code: the box opens for it and send-otp is not called.
    expect(await screen.findByText(STARTED.message)).toBeInTheDocument()
    expect(authV2Api.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
    expect(screen.getByText('Confirm the code we sent to your email.')).toBeInTheDocument()
    expect(screen.getByText(/Resend in \d+s/)).toBeInTheDocument()
    // No mobile step.
    expect(screen.queryByText(/Mobile/)).not.toBeInTheDocument()

    await confirmEmailCode(user)
    expect(authV2Api.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'reset-1', code: '123456' })
    await setNewPassword(user)

    expect(
      await screen.findByText('Login page: Password reset successfully. Please log in.'),
    ).toBeInTheDocument()
    // Only the reset's success shows, not the earlier session expiry.
    expect(auth.clearSessionExpired).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Your session expired')).not.toBeInTheDocument()
    expect(authV2Api.forgotPasswordReset).toHaveBeenCalledWith({
      session_id: 'reset-1',
      new_password: 'secret123',
      confirm_password: 'secret123',
    })
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(authApi.verifyEmailOtp).not.toHaveBeenCalled()
  })

  it('uses send-otp only for Resend, once the minute is up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = renderPage()
      await submitEmail(user)
      await screen.findByText(STARTED.message)
      expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()

      for (let second = 0; second < 61; second += 1) {
        await act(async () => {
          vi.advanceTimersByTime(1000)
        })
      }
      await user.click(screen.getByRole('button', { name: 'Resend code' }))

      await waitFor(() =>
        expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({
          session_id: 'reset-1',
          email: EMAIL,
        }),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    [
      '404 ACCOUNT_NOT_FOUND',
      () => apiError(404, 'ACCOUNT_NOT_FOUND', 'No account found with this email'),
      'No account found with this email address.',
    ],
    [
      '403 ACCOUNT_DISABLED',
      () => apiError(403, 'ACCOUNT_DISABLED', 'This account is disabled'),
      'This account is disabled, so its password cannot be reset. Contact support.',
    ],
    [
      '429 RESEND_COOLDOWN',
      () =>
        apiError(429, 'RESEND_COOLDOWN', 'Wait 37 seconds before requesting another code'),
      'A code was sent to this email less than a minute ago. Wait 37 seconds and try again.',
    ],
    [
      '429 RATE_LIMITED',
      () => apiError(429, 'RATE_LIMITED', 'Too many verification requests. Try again later.'),
      'Too many codes for this email. You can ask for 5 codes an hour, so try again later.',
    ],
  ])('shows %s from start and stays on the email step', async (_label, make, shown) => {
    authV2Api.forgotPasswordStart.mockRejectedValue(make())
    const user = renderPage()
    await submitEmail(user)

    expect(await screen.findByText(shown)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /^Email/ })).toBeInTheDocument()
  })

  it('shows a WEAK_PASSWORD reason under the password, on the same session', async () => {
    const reason = 'Password must contain at least 1 letter and 1 number'
    authV2Api.forgotPasswordReset.mockRejectedValue(apiError(400, 'WEAK_PASSWORD', reason))
    const user = renderPage()
    await submitEmail(user)
    await confirmEmailCode(user)

    await setNewPassword(user)

    expect(await screen.findAllByText(reason)).toHaveLength(1)
    expect(screen.getByText(reason).closest('.field')).toContainElement(
      screen.getByLabelText(/^Password\W*$/),
    )
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument()
  })

  it('shows a 422 VALIDATION_ERROR on the new password under that field', async () => {
    authV2Api.forgotPasswordReset.mockRejectedValue(
      apiError(422, 'VALIDATION_ERROR', 'new_password: Password must be at most 128 characters'),
    )
    const user = renderPage()
    await submitEmail(user)
    await confirmEmailCode(user)

    await setNewPassword(user)

    const shown = await screen.findByText('Password must be at most 128 characters')
    expect(shown.closest('.field')).toContainElement(screen.getByLabelText(/^Password\W*$/))
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument()
  })

  it('starts again when the reset session has expired', async () => {
    authV2Api.forgotPasswordReset.mockRejectedValue(apiError(410, 'SESSION_EXPIRED'))
    const user = renderPage()
    await submitEmail(user)
    await confirmEmailCode(user)

    await setNewPassword(user)

    expect(
      await screen.findByText(
        'Your reset session has expired. Reset sessions last 30 minutes — start again.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /^Email/ })).toBeInTheDocument()
  })
})
