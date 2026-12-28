import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import ForgotPasswordPage from '../ForgotPasswordPage'
import { authApi } from '../../../api/auth'
import { authV2Api } from '../../../api/authV2'
import { signInWithPhoneNumber } from 'firebase/auth'

// Every API module the page touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    authApi: {
      forgotPasswordStart: vi.fn(),
      forgotPasswordReset: vi.fn(),
      registerStart: vi.fn(),
      sendEmailOtp: vi.fn(),
      verifyEmailOtp: vi.fn(),
      verifyPhoneToken: vi.fn(),
    },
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
  authServiceOn: false,
  authServiceReady: true,
  sessionExpired: false,
  // Like the context: drops the expiry notice.
  clearSessionExpired: vi.fn(() => {
    auth.sessionExpired = false
  }),
}
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

const EMAIL = 'asha@example.com'
const OLD_STARTED = {
  session_id: 'old-1',
  mobile_number: '+919876543210',
  mobile_last4: '3210',
  message: 'Verification code sent to your email and registered mobile ending in 3210',
}
// What the auth service's start answers: it has already emailed the code.
const NEW_STARTED = { session_id: 'new-1', message: 'Verification code sent to your email' }

function apiError(status, code, message = code) {
  return Object.assign(new Error(message || `Request failed (${status})`), {
    status,
    code,
    data: { detail: code ? { code, message } : 'error' },
  })
}
const notFound = () => apiError(404, 'ACCOUNT_NOT_FOUND', 'No account found with this email')

function LoginStub() {
  const location = useLocation()
  return (
    <>
      {auth.sessionExpired && <p>Your session expired</p>}
      <p>Login page: {location.state?.message}</p>
    </>
  )
}

function renderPage({ authServiceOn }) {
  auth.authServiceOn = authServiceOn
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
  auth.authServiceReady = true
  // Arrived here from an expired session: login would show that notice.
  auth.sessionExpired = true
  authApi.forgotPasswordStart.mockResolvedValue(OLD_STARTED)
  authApi.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.forgotPasswordStart.mockResolvedValue(NEW_STARTED)
  authV2Api.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authV2Api.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.forgotPasswordReset.mockResolvedValue({
    email: EMAIL,
    message: 'Password reset successfully. Please log in.',
  })
})

describe('Forgot password: new auth service account', () => {
  it('switch on: resets there with the email code only, then goes to login', async () => {
    const user = renderPage({ authServiceOn: true })
    await submitEmail(user)

    // start emailed the code: the box opens for it and send-otp is not called.
    expect(await screen.findByText(NEW_STARTED.message)).toBeInTheDocument()
    expect(authV2Api.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
    expect(screen.getByText('Confirm the code we sent to your email.')).toBeInTheDocument()
    expect(screen.getByText(/Resend in \d+s/)).toBeInTheDocument()
    // No phone step.
    expect(screen.queryByLabelText('Registered mobile')).not.toBeInTheDocument()

    await confirmEmailCode(user)
    expect(authV2Api.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'new-1', code: '123456' })
    await setNewPassword(user)

    expect(
      await screen.findByText('Login page: Password reset successfully. Please log in.'),
    ).toBeInTheDocument()
    // Only the reset's success shows, not the earlier session expiry.
    expect(auth.clearSessionExpired).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Your session expired')).not.toBeInTheDocument()
    expect(authV2Api.forgotPasswordReset).toHaveBeenCalledWith({
      session_id: 'new-1',
      new_password: 'secret123',
      confirm_password: 'secret123',
    })
    expect(authApi.forgotPasswordStart).not.toHaveBeenCalled()
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(authApi.verifyEmailOtp).not.toHaveBeenCalled()
    expect(authApi.forgotPasswordReset).not.toHaveBeenCalled()
  })

  it('switch off: an email the existing reset does not know resets on the new service', async () => {
    authApi.forgotPasswordStart.mockRejectedValue(notFound())
    const user = renderPage({ authServiceOn: false })
    await submitEmail(user)

    await confirmEmailCode(user)
    await setNewPassword(user)

    expect(await screen.findByText(/^Login page/)).toBeInTheDocument()
    expect(authApi.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
    expect(authV2Api.forgotPasswordReset).toHaveBeenCalledTimes(1)
    expect(authApi.forgotPasswordReset).not.toHaveBeenCalled()
  })

  it('switch off: an existing account with no mobile on file resets on the new service', async () => {
    authApi.forgotPasswordStart.mockRejectedValue(
      apiError(400, 'PHONE_NOT_ON_FILE', 'This account has no registered mobile number'),
    )
    const user = renderPage({ authServiceOn: false })
    await submitEmail(user)

    expect(await screen.findByText(NEW_STARTED.message)).toBeInTheDocument()
    expect(authV2Api.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
    expect(screen.queryByLabelText('Registered mobile')).not.toBeInTheDocument()
    await confirmEmailCode(user)
    await setNewPassword(user)

    expect(await screen.findByText(/^Login page/)).toBeInTheDocument()
    expect(authV2Api.forgotPasswordReset).toHaveBeenCalledTimes(1)
    expect(authApi.forgotPasswordReset).not.toHaveBeenCalled()
  })

  it.each([
    ['ACCOUNT_NOT_FOUND', () => notFound()],
    ['503', () => apiError(503, 'AUTH_SERVICE_DISABLED')],
  ])(
    'switch off: shows the no-mobile message when the new service answers %s',
    async (_label, make) => {
      authApi.forgotPasswordStart.mockRejectedValue(
        apiError(400, 'PHONE_NOT_ON_FILE', 'This account has no registered mobile number'),
      )
      authV2Api.forgotPasswordStart.mockRejectedValue(make())
      const user = renderPage({ authServiceOn: false })
      await submitEmail(user)

      expect(
        await screen.findByText(
          'This account has no mobile number on file, so it cannot be reset here. Contact support.',
        ),
      ).toBeInTheDocument()
      expect(authV2Api.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
      expect(screen.getByRole('textbox', { name: /^Email/ })).toBeInTheDocument()
    },
  )

  it('uses send-otp only for Resend, once the minute is up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const user = renderPage({ authServiceOn: true })
      await submitEmail(user)
      await screen.findByText(NEW_STARTED.message)
      expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()

      for (let second = 0; second < 61; second += 1) {
        await act(async () => {
          vi.advanceTimersByTime(1000)
        })
      }
      await user.click(screen.getByRole('button', { name: 'Resend code' }))

      await waitFor(() =>
        expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({ session_id: 'new-1', email: EMAIL }),
      )
      expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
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
  ])('switch on: shows %s and does not fall back', async (_label, make, shown) => {
    authV2Api.forgotPasswordStart.mockRejectedValue(make())
    const user = renderPage({ authServiceOn: true })
    await submitEmail(user)

    expect(await screen.findByText(shown)).toBeInTheDocument()
    expect(authApi.forgotPasswordStart).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: /^Email/ })).toBeInTheDocument()
  })
})

describe('Forgot password: existing account', () => {
  it('switch off: works as before, with no new-service call', async () => {
    const user = renderPage({ authServiceOn: false })
    await submitEmail(user)

    expect(await screen.findByText(OLD_STARTED.message)).toBeInTheDocument()
    // The start call emailed the code: no send-otp, and the mobile step is there.
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Registered mobile')).toHaveValue('••••3210')
    await confirmEmailCode(user)
    expect(authApi.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'old-1', code: '123456' })
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(authV2Api.forgotPasswordStart).not.toHaveBeenCalled()
  })

  it('switch off: resets with email and SMS and the same body as before', async () => {
    signInWithPhoneNumber.mockResolvedValue({
      confirm: async () => ({ user: { getIdToken: async () => 'firebase-token' } }),
    })
    authApi.verifyPhoneToken.mockResolvedValue({ phone_verified: true })
    authApi.forgotPasswordReset.mockResolvedValue({ message: 'Password reset successfully.' })
    const user = renderPage({ authServiceOn: false })
    await submitEmail(user)
    await confirmEmailCode(user)

    await user.click(screen.getAllByRole('button', { name: 'Verify' })[0])
    await user.click(await screen.findByLabelText('Mobile code, digit 1 of 6'))
    await user.paste('654321')
    await user.click(screen.getByRole('button', { name: /^Confirm/ }))
    await waitFor(() => expect(screen.getAllByText('Verified')).toHaveLength(2))
    expect(authApi.verifyPhoneToken).toHaveBeenCalledWith({
      session_id: 'old-1',
      firebase_id_token: 'firebase-token',
      mobile_number: '+919876543210',
    })

    await setNewPassword(user)
    expect(await screen.findByText('Login page: Password reset successfully.')).toBeInTheDocument()
    expect(screen.queryByText('Your session expired')).not.toBeInTheDocument()
    expect(authApi.forgotPasswordReset).toHaveBeenCalledWith({
      session_id: 'old-1',
      email: EMAIL,
      mobile_number: '+919876543210',
      new_password: 'secret123',
      confirm_password: 'secret123',
    })
    expect(authV2Api.forgotPasswordReset).not.toHaveBeenCalled()
  })

  it('switch off: shows a 400 WEAK_PASSWORD from the existing reset under the password', async () => {
    signInWithPhoneNumber.mockResolvedValue({
      confirm: async () => ({ user: { getIdToken: async () => 'firebase-token' } }),
    })
    authApi.verifyPhoneToken.mockResolvedValue({ phone_verified: true })
    authApi.forgotPasswordReset.mockRejectedValue(
      apiError(400, 'WEAK_PASSWORD', 'Password must contain at least 1 letter and 1 number'),
    )
    const user = renderPage({ authServiceOn: false })
    await submitEmail(user)
    await confirmEmailCode(user)
    await user.click(screen.getAllByRole('button', { name: 'Verify' })[0])
    await user.click(await screen.findByLabelText('Mobile code, digit 1 of 6'))
    await user.paste('654321')
    await user.click(screen.getByRole('button', { name: /^Confirm/ }))
    await waitFor(() => expect(screen.getAllByText('Verified')).toHaveLength(2))

    await setNewPassword(user)

    const reason = 'Password must contain at least 1 letter and 1 number'
    expect(await screen.findAllByText(reason)).toHaveLength(1)
    expect(screen.getByText(reason).closest('.field')).toContainElement(
      screen.getByLabelText(/^Password\W*$/),
    )
    // Still on the password step, with the same session: only the password changes.
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument()
    expect(screen.queryByText(/^Login page/)).not.toBeInTheDocument()
  })

  it.each([
    ['ACCOUNT_NOT_FOUND', notFound()],
    ['503', apiError(503, 'AUTH_SERVICE_DISABLED')],
  ])('switch on: %s from the new service uses the existing reset', async (_label, err) => {
    authV2Api.forgotPasswordStart.mockRejectedValue(err)
    const user = renderPage({ authServiceOn: true })
    await submitEmail(user)

    expect(await screen.findByText(OLD_STARTED.message)).toBeInTheDocument()
    expect(screen.getByLabelText('Registered mobile')).toBeInTheDocument()
    expect(authApi.forgotPasswordStart).toHaveBeenCalledWith({ email: EMAIL })
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
  })

  it('shows the existing reset error when neither system knows the email', async () => {
    authApi.forgotPasswordStart.mockRejectedValue(notFound())
    authV2Api.forgotPasswordStart.mockRejectedValue(apiError(504, 'AUTH_SERVICE_TIMEOUT'))
    const user = renderPage({ authServiceOn: false })
    await submitEmail(user)

    expect(await screen.findByText('No account found with this email address.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /^Email/ })).toBeInTheDocument()
  })

  it('waits for the switch before Continue can be used', () => {
    auth.authServiceReady = false
    renderPage({ authServiceOn: false })
    expect(screen.getByRole('button', { name: /Continue/ })).toBeDisabled()
  })
})
