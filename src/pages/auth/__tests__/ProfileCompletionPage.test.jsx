import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ProfileCompletionPage from '../ProfileCompletionPage'
import { authApi } from '../../../api/auth'
import { refreshAuthV2Session } from '../../../api/client'

// Every API module the page touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    authApi: {
      profileStart: vi.fn(),
      profileComplete: vi.fn(),
      sendEmailOtp: vi.fn(),
      verifyEmailOtp: vi.fn(),
    },
  }
})
vi.mock('../../../api/authV2', () => ({ authV2Api: {} }))
vi.mock('../../../api/client', () => ({
  api: {},
  setCsrfToken: vi.fn(),
  clearCsrfToken: vi.fn(),
  refreshAuthV2Session: vi.fn(),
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

async function verifyEmail(user) {
  await user.click(screen.getByRole('button', { name: 'Verify' }))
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
  authApi.profileStart.mockResolvedValue({ session_id: 'p-1' })
  authApi.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authApi.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authApi.profileComplete.mockResolvedValue({ profile_completed: true })
  refreshAuthV2Session.mockResolvedValue(true)
  auth.refresh.mockResolvedValue({ ...STAFF, profile_completed: true })
})

describe('Staff first-login profile', () => {
  it('verifies the email only, then saves the mobile and employee ID', async () => {
    const user = renderPage()
    // No mobile code: the mobile is a plain field, and the email can be
    // verified before it is filled in.
    expect(screen.getAllByRole('button', { name: 'Verify' })).toHaveLength(1)
    expect(screen.queryByText(/Mobile code/)).not.toBeInTheDocument()

    await verifyEmail(user)
    expect(authApi.profileStart).toHaveBeenCalledWith({ email: STAFF.email })
    expect(authApi.sendEmailOtp).toHaveBeenCalledWith({ session_id: 'p-1', email: STAFF.email })
    expect(authApi.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'p-1', code: '123456' })

    await fillDetails(user)
    await user.click(saveButton())

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authApi.profileStart).toHaveBeenCalledTimes(1)
    expect(authApi.profileComplete).toHaveBeenCalledWith({
      session_id: 'p-1',
      email: STAFF.email,
      mobile_number: '+919876543210',
      employee_id: 'EMP42',
    })
    // A new token (profile_completed true) before the user is read again.
    expect(authApi.profileComplete.mock.invocationCallOrder[0]).toBeLessThan(
      refreshAuthV2Session.mock.invocationCallOrder[0],
    )
    expect(refreshAuthV2Session.mock.invocationCallOrder[0]).toBeLessThan(
      auth.refresh.mock.invocationCallOrder[0],
    )
  })

  it('takes an Indian mobile number of exactly 10 digits', async () => {
    const user = renderPage()
    // +91 is fixed: there is no country picker.
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Country code')).toHaveTextContent('+91')

    await verifyEmail(user)
    await user.type(mobileInput(), '98765')
    await user.type(screen.getByLabelText(/^Employee ID/), 'emp42')

    expect(saveButton()).toBeDisabled()
    expect(screen.getByText('Enter your 10-digit mobile number to continue.')).toBeInTheDocument()

    await user.type(mobileInput(), '43210')
    expect(saveButton()).toBeEnabled()
  })

  it('keeps Save off until the email is verified', async () => {
    const user = renderPage()
    await fillDetails(user)

    expect(saveButton()).toBeDisabled()
    expect(screen.getByText('Verify your email to continue.')).toBeInTheDocument()
  })

  it('with the email code off: opens the session at save, with no code', async () => {
    config.emailRequired = false
    const user = renderPage()
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument()

    await fillDetails(user)
    await user.click(saveButton())

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authApi.profileStart).toHaveBeenCalledWith({ email: STAFF.email })
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(authApi.profileComplete).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: 'p-1', employee_id: 'EMP42' }),
    )
  })

  it('shows PHONE_TAKEN under the mobile field', async () => {
    authApi.profileComplete.mockRejectedValue(
      apiError('PHONE_TAKEN', 'This mobile number is already used by another account'),
    )
    const user = renderPage()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(saveButton())

    const shown = await screen.findByText('That mobile number is already registered.')
    expect(shown.closest('.field')).toContainElement(mobileInput())
    expect(screen.queryByText('Admin home')).not.toBeInTheDocument()
  })

  it('asks for the email again when the session has expired', async () => {
    authApi.profileComplete.mockRejectedValue(apiError('SESSION_EXPIRED'))
    const user = renderPage()
    await verifyEmail(user)
    await fillDetails(user)
    await user.click(saveButton())

    expect(
      await screen.findByText('Your verification expired. Verify your email again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Verified')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Verify' })).toBeInTheDocument()
  })
})
