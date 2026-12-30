import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import EvaluatorRegisterForm from '../EvaluatorRegisterForm'
import { authApi } from '../../../api/auth'
import { authV2Api } from '../../../api/authV2'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module the form touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    authApi: {
      registerStart: vi.fn(),
      sendEmailOtp: vi.fn(),
      verifyEmailOtp: vi.fn(),
      registrationConfig: vi.fn(),
    },
  }
})
vi.mock('../../../api/authV2', () => ({
  authV2Api: {
    registerStart: vi.fn(),
    sendEmailOtp: vi.fn(),
    verifyEmailOtp: vi.fn(),
    registerEvaluatorComplete: vi.fn(),
    registrationConfig: vi.fn(),
  },
}))
vi.mock('../../../api/client', () => ({ api: {}, setCsrfToken: vi.fn() }))
// The verification hook still imports Firebase; sign-up never uses it.
vi.mock('../../../lib/firebase', () => ({ getFirebaseAuth: vi.fn(() => ({})) }))
vi.mock('../../../lib/firebasePhone', () => ({
  RECAPTCHA_CONTAINER_ID: 'recaptcha-container',
  clearRecaptcha: vi.fn(),
  createRecaptcha: vi.fn(),
  firebaseCodeMessage: vi.fn(() => 'code error'),
  firebasePhoneMessage: vi.fn(() => 'phone error'),
}))
vi.mock('firebase/auth', () => ({ signInWithPhoneNumber: vi.fn(), signOut: vi.fn() }))
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn() }))

/** A rejected API call shaped like ApiError: `{ status, code, data: { detail } }`. */
function apiError(code, message = code, status = 400) {
  return Object.assign(new Error(message), { status, code, data: { detail: { code, message } } })
}

function renderForm() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/register/evaluator']}>
      <Routes>
        <Route path="/register/evaluator" element={<EvaluatorRegisterForm />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return user
}

const emailInput = () => screen.findByRole('textbox', { name: /^Nxtwave email/ })
const submitButton = () => screen.getByRole('button', { name: 'Complete registration' })
const fieldOf = (element) => element.closest('.field')

async function verifyEmail(user, email = 'ravi@nxtwave.co.in') {
  await user.type(await emailInput(), email)
  await user.click(screen.getByRole('button', { name: 'Verify' }))
  await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: 'Confirm code' }))
  await screen.findByText('Verified')
}

async function fillDetails(user) {
  await user.type(screen.getByLabelText(/^First name/), 'Ravi')
  await user.type(screen.getByLabelText(/^Last name/), 'Kumar')
  await user.type(screen.getByLabelText(/^Employee ID/), 'NW0003800')
  await user.type(screen.getByPlaceholderText('9876543210'), '9876543210')
  await user.type(screen.getByLabelText(/^Password/), 'secret123')
  await user.type(screen.getByLabelText(/^Confirm password/), 'secret123')
}

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  authV2Api.registrationConfig.mockResolvedValue({
    evaluator: { email_verification_enabled: true },
  })
  authV2Api.registerStart.mockResolvedValue({ session_id: 'sess-1' })
  authV2Api.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authV2Api.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.registerEvaluatorComplete.mockResolvedValue({
    approval_status: 'pending',
    message: 'Evaluator registration submitted. Your account is pending admin approval.',
  })
})

describe('EvaluatorRegisterForm: on the auth service', () => {
  it('reads the auth service config and verifies the email there, with no mobile code', async () => {
    const user = renderForm()
    await verifyEmail(user)

    expect(authV2Api.registrationConfig).toHaveBeenCalled()
    expect(authApi.registrationConfig).not.toHaveBeenCalled()
    expect(authV2Api.registerStart).toHaveBeenCalledWith({
      role: 'evaluator',
      email: 'ravi@nxtwave.co.in',
    })
    expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({
      session_id: 'sess-1',
      email: 'ravi@nxtwave.co.in',
    })
    expect(authApi.registerStart).not.toHaveBeenCalled()
    // One Verify button only: the email's.
    expect(screen.queryAllByRole('button', { name: 'Verify' })).toHaveLength(0)
  })

  it('signs up with the 10-digit mobile number and shows the pending message', async () => {
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(submitButton())

    await waitFor(() =>
      expect(authV2Api.registerEvaluatorComplete).toHaveBeenCalledWith({
        session_id: 'sess-1',
        first_name: 'Ravi',
        last_name: 'Kumar',
        employee_id: 'NW0003800',
        email: 'ravi@nxtwave.co.in',
        mobile_number: '9876543210',
        password: 'secret123',
        confirm_password: 'secret123',
      }),
    )
    expect(
      await screen.findByText(
        'Evaluator registration submitted. Your account is pending admin approval.',
      ),
    ).toBeInTheDocument()
  })

  it('keeps the form after 502 EVALUATOR_NOT_SAVED so it can be sent again', async () => {
    authV2Api.registerEvaluatorComplete.mockRejectedValueOnce(
      apiError('EVALUATOR_NOT_SAVED', 'Your registration could not be saved.', 502),
    )
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(submitButton())

    expect(
      await screen.findByText('Your registration could not be saved. Please try again.'),
    ).toBeInTheDocument()
    expect(submitButton()).toBeEnabled()

    await user.click(submitButton())
    expect(
      await screen.findByText(
        'Evaluator registration submitted. Your account is pending admin approval.',
      ),
    ).toBeInTheDocument()
    expect(authV2Api.registerEvaluatorComplete).toHaveBeenCalledTimes(2)
    expect(authV2Api.registerEvaluatorComplete.mock.calls[1][0].session_id).toBe('sess-1')
  })

  it('puts PHONE_TAKEN under the mobile field', async () => {
    authV2Api.registerEvaluatorComplete.mockRejectedValueOnce(apiError('PHONE_TAKEN', 'taken', 409))
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(submitButton())

    const message = await screen.findByText('That mobile number is already registered.')
    expect(fieldOf(message)).toBe(fieldOf(screen.getByPlaceholderText('9876543210')))
  })

  it('puts a 422 VALIDATION_ERROR on a password field under that field', async () => {
    authV2Api.registerEvaluatorComplete.mockRejectedValueOnce(
      apiError(
        'VALIDATION_ERROR',
        'password: Password must be at most 128 characters; confirm_password_matching: Password and confirm password do not match',
        422,
      ),
    )
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(submitButton())

    const weak = await screen.findByText('Password must be at most 128 characters')
    expect(fieldOf(weak)).toBe(fieldOf(screen.getByLabelText(/^Password/)))
    const mismatch = screen.getByText('Password and confirm password do not match')
    expect(fieldOf(mismatch)).toBe(fieldOf(screen.getByLabelText(/^Confirm password/)))
  })

  it('asks to verify the email again after IDENTIFIER_MISMATCH', async () => {
    authV2Api.registerEvaluatorComplete.mockRejectedValueOnce(
      apiError('IDENTIFIER_MISMATCH', 'mismatch'),
    )
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(submitButton())

    expect(
      await screen.findByText('This is not the email you verified. Verify it again.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify' })).toBeInTheDocument()
    expect(submitButton()).toBeDisabled()
  })

  it('with the email code off, opens the session with the email at submit', async () => {
    authV2Api.registrationConfig.mockResolvedValue({
      evaluator: { email_verification_enabled: false },
    })
    const user = renderForm()
    await user.type(await emailInput(), 'ravi@nxtwave.co.in')
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument()
    await fillDetails(user)
    await user.click(submitButton())

    await waitFor(() => expect(authV2Api.registerEvaluatorComplete).toHaveBeenCalled())
    expect(authV2Api.registerStart).toHaveBeenCalledWith({
      role: 'evaluator',
      email: 'ravi@nxtwave.co.in',
    })
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
    expect(authV2Api.registerEvaluatorComplete.mock.calls[0][0]).toMatchObject({
      session_id: 'sess-1',
      mobile_number: '9876543210',
    })
  })

  it('wants exactly 10 digits for the mobile number', async () => {
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user)
    await user.clear(screen.getByPlaceholderText('9876543210'))
    await user.type(screen.getByPlaceholderText('9876543210'), '98765')

    expect(submitButton()).toBeDisabled()
    expect(screen.getByText('Enter your 10-digit mobile number.')).toBeInTheDocument()
  })
})
