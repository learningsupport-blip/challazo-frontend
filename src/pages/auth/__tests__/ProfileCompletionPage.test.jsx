import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ProfileCompletionPage from '../ProfileCompletionPage'
import { authV2Api } from '../../../api/authV2'

// Every API module the page touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', () => ({ authApi: {} }))
vi.mock('../../../api/authV2', () => ({
  authV2Api: {
    profileStart: vi.fn(),
    profileComplete: vi.fn(),
    sendEmailOtp: vi.fn(),
    verifyEmailOtp: vi.fn(),
  },
}))
vi.mock('../../../api/client', () => ({
  api: {},
  setCsrfToken: vi.fn(),
  clearCsrfToken: vi.fn(),
}))
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn() }))
// The Application Access email checkbox, set per test.
const config = { ready: true, emailRequired: true }
vi.mock('../../../hooks/useRegistrationConfig', () => ({ useRegistrationConfig: () => config }))

const STAFF = { email: 'new.admin@nxtwave.co.in', role: 'admin', profile_completed: false }
const auth = { user: STAFF, refresh: vi.fn(), logout: vi.fn() }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

function apiError(code, message = code) {
  return Object.assign(new Error(message), { code, data: { detail: { code, message } } })
}

function renderPage() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/complete-profile']}>
      <Routes>
        <Route path="/complete-profile" element={<ProfileCompletionPage />} />
        <Route path="/admin/*" element={<p>Admin home</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return user
}

// The page's MobileField has no id, so its label is not tied to the input.
const mobileInput = () => screen.getByPlaceholderText('9876543210')
const saveButton = () => screen.getByRole('button', { name: 'Save and continue' })
const verifyButton = () => screen.getByRole('button', { name: 'Verify' })

async function verifyEmail(user) {
  await user.click(verifyButton())
  await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: /^Confirm/ }))
  await screen.findByText('Verified')
}

async function fillDetails(user) {
  await user.type(mobileInput(), '9876543210')
  await user.type(screen.getByLabelText(/^Employee ID/), 'emp42')
}

beforeEach(() => {
  vi.clearAllMocks()
  config.emailRequired = true
  authV2Api.profileStart.mockResolvedValue({ session_id: 'p-1' })
  authV2Api.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authV2Api.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.profileComplete.mockResolvedValue({ profile_completed: true, access_token: 't2' })
  auth.refresh.mockResolvedValue({ ...STAFF, profile_completed: true })
})

describe('Staff first-login profile', () => {
  it('starts with the mobile on the auth service, verifies the email, then saves', async () => {
    const user = renderPage()
    // No mobile code: the mobile is a plain field.
    expect(screen.getAllByRole('button', { name: 'Verify' })).toHaveLength(1)
    expect(screen.queryByText(/Mobile code/)).not.toBeInTheDocument()

    await fillDetails(user)
    await verifyEmail(user)
    expect(authV2Api.profileStart).toHaveBeenCalledWith({
      email: STAFF.email,
      mobile_number: '9876543210',
    })
    expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({ session_id: 'p-1', email: STAFF.email })
    expect(authV2Api.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'p-1', code: '123456' })

    await user.click(saveButton())

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authV2Api.profileStart).toHaveBeenCalledTimes(1)
    expect(authV2Api.profileComplete).toHaveBeenCalledWith({
      session_id: 'p-1',
      email: STAFF.email,
      mobile_number: '9876543210',
      employee_id: 'EMP42',
    })
    // The user is read again after the save, to see profile_completed true.
    expect(authV2Api.profileComplete.mock.invocationCallOrder[0]).toBeLessThan(
      auth.refresh.mock.invocationCallOrder[0],
    )
  })

  it('keeps Verify off until the mobile number is filled in', async () => {
    const user = renderPage()
    expect(verifyButton()).toBeDisabled()
    expect(screen.getByText('Enter your 10-digit mobile number to continue.')).toBeInTheDocument()

    await user.type(mobileInput(), '9876543210')

    expect(verifyButton()).toBeEnabled()
  })

  it('takes an Indian mobile number of exactly 10 digits', async () => {
    const user = renderPage()
    // +91 is fixed: there is no country picker.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Country code')).toHaveTextContent('+91')

    await user.type(mobileInput(), '98765')
    await user.type(screen.getByLabelText(/^Employee ID/), 'emp42')

    expect(verifyButton()).toBeDisabled()
    expect(saveButton()).toBeDisabled()
    expect(screen.getByText('Enter your 10-digit mobile number to continue.')).toBeInTheDocument()

    await user.type(mobileInput(), '43210')
    await verifyEmail(user)
    expect(saveButton()).toBeEnabled()
  })

  it('keeps Save off until the email is verified', async () => {
    const user = renderPage()
    await fillDetails(user)

    expect(saveButton()).toBeDisabled()
    expect(screen.getByText('Verify your email to continue.')).toBeInTheDocument()
  })

  it('asks to verify again when the mobile changes after the code', async () => {
    const user = renderPage()
    await fillDetails(user)
    await verifyEmail(user)

    await user.clear(mobileInput())
    await user.type(mobileInput(), '9123456780')

    expect(screen.queryByText('Verified')).not.toBeInTheDocument()
    expect(saveButton()).toBeDisabled()

    authV2Api.profileStart.mockResolvedValue({ session_id: 'p-2' })
    await verifyEmail(user)
    expect(authV2Api.profileStart).toHaveBeenLastCalledWith({
      email: STAFF.email,
      mobile_number: '9123456780',
    })
    await user.click(saveButton())

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authV2Api.profileComplete).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: 'p-2', mobile_number: '9123456780' }),
    )
  })

  it('with the email code off: opens the session at save, with no code', async () => {
    config.emailRequired = false
    const user = renderPage()
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument()

    await fillDetails(user)
    await user.click(saveButton())

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authV2Api.profileStart).toHaveBeenCalledWith({
      email: STAFF.email,
      mobile_number: '9876543210',
    })
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
    expect(authV2Api.profileComplete).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: 'p-1', employee_id: 'EMP42' }),
    )
  })

  it('shows PHONE_TAKEN at start under the mobile field', async () => {
    authV2Api.profileStart.mockRejectedValue(
      apiError('PHONE_TAKEN', 'An account with this mobile number already exists'),
    )
    const user = renderPage()
    await fillDetails(user)
    await user.click(verifyButton())

    const shown = await screen.findByText('That mobile number is already registered.')
    expect(shown.closest('.field')).toContainElement(mobileInput())
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
  })

  it('shows a start failure only under the mobile field, with the code box closed', async () => {
    authV2Api.profileStart.mockRejectedValue(
      apiError('PHONE_TAKEN', 'An account with this mobile number already exists'),
    )
    const user = renderPage()
    await fillDetails(user)
    await user.click(verifyButton())

    await screen.findByText('That mobile number is already registered.')
    // Once only: not in the email code box as well.
    expect(screen.getAllByText('That mobile number is already registered.')).toHaveLength(1)
    // No code was sent, so the code box stays closed and Verify is back.
    expect(screen.queryByText('Email code')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Email code, digit 1 of 6')).not.toBeInTheDocument()
    expect(verifyButton()).toBeEnabled()

    // A new number clears the error, and Verify works.
    authV2Api.profileStart.mockResolvedValue({ session_id: 'p-2' })
    await user.clear(mobileInput())
    await user.type(mobileInput(), '9123456780')
    expect(screen.queryByText('That mobile number is already registered.')).not.toBeInTheDocument()
    await verifyEmail(user)
    expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({ session_id: 'p-2', email: STAFF.email })
  })

  it('shows PHONE_TAKEN at save under the mobile field', async () => {
    authV2Api.profileComplete.mockRejectedValue(
      apiError('PHONE_TAKEN', 'An account with this mobile number already exists'),
    )
    const user = renderPage()
    await fillDetails(user)
    await verifyEmail(user)
    await user.click(saveButton())

    const shown = await screen.findByText('That mobile number is already registered.')
    expect(shown.closest('.field')).toContainElement(mobileInput())
    expect(screen.queryByText('Admin home')).not.toBeInTheDocument()
  })

  it('asks for the email again when the session has expired', async () => {
    authV2Api.profileComplete.mockRejectedValue(apiError('SESSION_EXPIRED'))
    const user = renderPage()
    await fillDetails(user)
    await verifyEmail(user)
    await user.click(saveButton())

    expect(
      await screen.findByText('Your verification expired. Verify your email again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Verified')).not.toBeInTheDocument()
    expect(verifyButton()).toBeInTheDocument()
  })
})
