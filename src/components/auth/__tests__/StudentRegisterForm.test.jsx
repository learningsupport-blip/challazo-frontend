import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import StudentRegisterForm from '../StudentRegisterForm'
import { authApi } from '../../../api/auth'
import { authV2Api } from '../../../api/authV2'
import { productsApi } from '../../../api/products'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module the form touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    authApi: { sendEmailOtp: vi.fn(), verifyEmailOtp: vi.fn() },
  }
})
vi.mock('../../../api/products', async (importActual) => {
  const actual = await importActual()
  return { ...actual, productsApi: { list: vi.fn() } }
})
vi.mock('../../../api/client', () => ({ api: {}, setCsrfToken: vi.fn() }))
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn() }))

vi.mock('../../../api/authV2', () => ({
  authV2Api: {
    registerStart: vi.fn(),
    sendEmailOtp: vi.fn(),
    verifyEmailOtp: vi.fn(),
    registerComplete: vi.fn(),
  },
}))

const continueAuthV2Session = vi.fn()
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ continueAuthV2Session }) }))

// The auth service's student email switch. On unless a test turns it off.
const config = { ready: true, emailRequired: true }
const useRegistrationConfig = vi.fn(() => config)
vi.mock('../../../hooks/useRegistrationConfig', () => ({
  useRegistrationConfig: (...args) => useRegistrationConfig(...args),
}))

const PRODUCTS = [
  { id: 'p-niat', name: 'NIAT', category: 'NIAT' },
  { id: 'p-ccbp', name: 'CCBP 4.0 Academy', category: 'NON_NIAT' },
]

/** A rejected API call shaped like ApiError: `{ code, data: { detail } }`. */
function apiError(code, message = code) {
  return Object.assign(new Error(message), { code, data: { detail: { code, message } } })
}

function renderForm() {
  return renderWithContainer().user
}

function renderWithContainer() {
  const user = userEvent.setup()
  const result = render(
    <MemoryRouter initialEntries={['/register']}>
      <Routes>
        <Route path="/register" element={<StudentRegisterForm />} />
        <Route path="/student" element={<p>Student home</p>} />
        <Route path="/complete-profile" element={<p>Complete profile page</p>} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return { user, container: result.container }
}

const emailInput = () => screen.getByRole('textbox', { name: /^Email\W*$/ })
const verifyButton = () => screen.getByRole('button', { name: 'Verify' })
const createButton = () => screen.getByRole('button', { name: 'Create account' })
/** The error or hint text under one labelled field. */
const fieldOf = (element) => element.closest('.field')

async function verifyEmail(user, email = 'asha@example.com') {
  await user.type(emailInput(), email)
  await user.click(verifyButton())
  await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: 'Confirm' }))
  await screen.findByText('Verified')
}

async function fillDetails(user, { nxtwave = 'No', product } = {}) {
  await user.type(screen.getByLabelText(/^First name/), 'Asha')
  await user.type(screen.getByLabelText(/^Last name/), 'Rao')
  await user.click(screen.getByRole('radio', { name: nxtwave }))
  if (product) {
    const select = screen.getByLabelText(/^Select your product/)
    await waitFor(() => expect(select).toBeEnabled())
    await user.selectOptions(select, product)
  }
  await user.type(screen.getByLabelText(/^Password/), 'secret123')
  await user.type(screen.getByLabelText(/^Confirm password/), 'secret123')
}

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  config.ready = true
  config.emailRequired = true
  productsApi.list.mockResolvedValue(PRODUCTS)
  authV2Api.registerStart.mockResolvedValue({ session_id: 'sess-1' })
  authV2Api.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authV2Api.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.registerComplete.mockResolvedValue({ access_token: 'abc', csrf_token: 'csrf' })
  continueAuthV2Session.mockResolvedValue({ role: 'student', profile_completed: true })
})

describe('StudentRegisterForm: email verification', () => {
  it('puts the name fields first, then the email, then the NxtWave question', () => {
    renderForm()
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    const firstName = screen.getByLabelText(/^First name/)
    const lastName = screen.getByLabelText(/^Last name/)
    const email = emailInput()
    const yes = screen.getByRole('radio', { name: 'Yes' })
    expect(follows(firstName, lastName)).toBe(true)
    expect(follows(lastName, email)).toBe(true)
    expect(follows(email, yes)).toBe(true)
  })

  it('keeps Verify disabled for an invalid email and enables it for a valid one', async () => {
    const user = renderForm()
    expect(verifyButton()).toBeDisabled()
    await user.type(emailInput(), 'asha@example')
    expect(verifyButton()).toBeDisabled()
    await user.type(emailInput(), '.com')
    expect(verifyButton()).toBeEnabled()
  })

  it('opens a session, sends the OTP and shows the code box', async () => {
    const user = renderForm()
    await user.type(emailInput(), 'Asha@Example.com')
    await user.click(verifyButton())

    expect(authV2Api.registerStart).toHaveBeenCalledWith({ email: 'asha@example.com' })
    expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({
      session_id: 'sess-1',
      email: 'asha@example.com',
    })
    expect(await screen.findByRole('group', { name: 'Email code' })).toBeInTheDocument()
    expect(screen.getByText(/Code sent to asha@example.com/)).toBeInTheDocument()
    expect(screen.getByText(/Resend in \d+s/)).toBeInTheDocument()
  })

  it('verifies with the right code, locks the email and shows only Verified', async () => {
    const user = renderForm()
    await verifyEmail(user)

    expect(authV2Api.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'sess-1', code: '123456' })
    expect(emailInput()).toBeDisabled()
    expect(screen.getByText('Verified')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change email' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument()
  })

  it('shows a wrong code error under the email', async () => {
    authV2Api.verifyEmailOtp.mockRejectedValue(apiError('INVALID_CODE'))
    const user = renderForm()
    await user.type(emailInput(), 'asha@example.com')
    await user.click(verifyButton())
    await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
    await user.paste('000000')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(
      await screen.findByText('That code is not correct. Check it and try again, or resend.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Verified')).not.toBeInTheDocument()
  })

  it('shows an expired code and too many attempts as clear messages', async () => {
    authV2Api.verifyEmailOtp
      .mockRejectedValueOnce(apiError('EXPIRED'))
      .mockRejectedValueOnce(apiError('TOO_MANY_ATTEMPTS'))
    const user = renderForm()
    await user.type(emailInput(), 'asha@example.com')
    await user.click(verifyButton())
    await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
    await user.paste('111111')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('That code has expired. Resend to get a new one.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(
      await screen.findByText('Too many incorrect attempts. Request a new code to continue.'),
    ).toBeInTheDocument()
  })

  it('shows "already registered" under the email field', async () => {
    authV2Api.registerStart.mockRejectedValue(apiError('EMAIL_TAKEN'))
    const user = renderForm()
    await user.type(emailInput(), 'taken@example.com')
    await user.click(verifyButton())

    expect(
      await within(fieldOf(emailInput())).findByText(
        'That email is already registered. Sign in instead.',
      ),
    ).toBeInTheDocument()
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
  })
})

describe('StudentRegisterForm: the rest of the form', () => {
  it('shows no error text on an empty form', () => {
    const { container } = renderWithContainer()
    expect(createButton()).toBeDisabled()
    expect(container.querySelectorAll('.field__error')).toHaveLength(0)
    expect(screen.queryByText(/^Enter your/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Verify your email/)).not.toBeInTheDocument()
  })

  it('shows a field error only after the field is left', async () => {
    const user = renderForm()
    const firstName = screen.getByLabelText(/^First name/)

    await user.click(firstName)
    expect(within(fieldOf(firstName)).queryByText('Enter your first name')).not.toBeInTheDocument()

    await user.tab()
    expect(within(fieldOf(firstName)).getByText('Enter your first name')).toBeInTheDocument()
    // Only the field that was left: Last name was only focused, not left.
    expect(screen.queryByText('Enter your last name')).not.toBeInTheDocument()

    await user.type(firstName, 'Asha')
    expect(within(fieldOf(firstName)).queryByText('Enter your first name')).not.toBeInTheDocument()

    await user.type(emailInput(), 'asha@example')
    await user.tab()
    expect(within(fieldOf(emailInput())).getByText('Enter a valid email')).toBeInTheDocument()
  })

  it('keeps Create account disabled until the email is verified and every field is valid', async () => {
    const user = renderForm()
    expect(createButton()).toBeDisabled()

    await fillDetails(user, { nxtwave: 'No' })
    await user.type(emailInput(), 'asha@example.com')
    expect(createButton()).toBeDisabled()

    await user.click(verifyButton())
    await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
    await user.paste('123456')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    await screen.findByText('Verified')

    expect(createButton()).toBeEnabled()

    // A field going invalid again disables it; it was already left once, so its error shows.
    const firstName = screen.getByLabelText(/^First name/)
    await user.clear(firstName)
    expect(createButton()).toBeDisabled()
    expect(within(fieldOf(firstName)).getByText('Enter your first name')).toBeInTheDocument()
  })

  it('shows the product dropdown from /products for Yes and hides it for No', async () => {
    const user = renderForm()
    expect(screen.queryByLabelText(/^Select your product/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Yes' }))
    const select = screen.getByLabelText(/^Select your product/)
    expect(await within(select).findByRole('option', { name: 'NIAT' })).toBeInTheDocument()
    expect(within(select).getByRole('option', { name: 'CCBP 4.0 Academy' })).toBeInTheDocument()
    expect(productsApi.list).toHaveBeenCalled()

    await user.click(screen.getByRole('radio', { name: 'No' }))
    expect(screen.queryByLabelText(/^Select your product/)).not.toBeInTheDocument()
  })

  it('sends the V2 body with product_id for Yes', async () => {
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'Yes', product: 'p-ccbp' })
    await user.click(createButton())

    await waitFor(() => expect(authV2Api.registerComplete).toHaveBeenCalledTimes(1))
    expect(authV2Api.registerComplete).toHaveBeenCalledWith({
      session_id: 'sess-1',
      first_name: 'Asha',
      last_name: 'Rao',
      email: 'asha@example.com',
      password: 'secret123',
      confirm_password: 'secret123',
      is_nxtwave_student: true,
      product_id: 'p-ccbp',
    })
    expect(await screen.findByText('Student home')).toBeInTheDocument()
  })

  it('sends is_nxtwave_student: false and no product_id for No', async () => {
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    await waitFor(() => expect(authV2Api.registerComplete).toHaveBeenCalledTimes(1))
    const body = authV2Api.registerComplete.mock.calls[0][0]
    expect(body.is_nxtwave_student).toBe(false)
    expect(body).not.toHaveProperty('product_id')
    expect(body.session_id).toBe('sess-1')
  })

  it('shows backend field errors under the right field', async () => {
    authV2Api.registerComplete
      .mockRejectedValueOnce(apiError('PRODUCT_INACTIVE'))
      .mockRejectedValueOnce(apiError('EMAIL_TAKEN'))
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'Yes', product: 'p-niat' })

    await user.click(createButton())
    const select = screen.getByLabelText(/^Select your product/)
    expect(
      await within(fieldOf(select)).findByText('This product is not open for sign-up. Choose another.'),
    ).toBeInTheDocument()
    // The product went away: the pick is cleared and the list fetched again.
    expect(select).toHaveValue('')

    await user.selectOptions(select, 'p-ccbp')
    await user.click(createButton())
    expect(
      await within(fieldOf(emailInput())).findByText(
        'That email is already registered. Sign in instead.',
      ),
    ).toBeInTheDocument()
  })

  it('sends every sign-up call to the auth service, none to the old one', async () => {
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    await screen.findByText('Student home')
    expect(authV2Api.registerComplete).toHaveBeenCalledTimes(1)
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(authApi.verifyEmailOtp).not.toHaveBeenCalled()
  })

  it('asks for the email to be verified again when the backend says NOT_VERIFIED', async () => {
    authV2Api.registerComplete.mockRejectedValue(apiError('NOT_VERIFIED'))
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    expect(
      await within(fieldOf(emailInput())).findByText(
        'Verify your email before creating your account.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('Verified')).not.toBeInTheDocument()
    expect(createButton()).toBeDisabled()
  })
})

describe('StudentRegisterForm: the student email switch', () => {
  it('reads the student switch from the auth service', () => {
    renderForm()
    expect(useRegistrationConfig).toHaveBeenCalledWith('student', { authService: true })
  })

  it('shows a loading state until the switch is known', () => {
    config.ready = false
    renderForm()
    expect(screen.getByRole('status', { name: 'Loading registration…' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create account' })).not.toBeInTheDocument()
  })

  it('switch on: shows Verify, and Create account waits for the code', async () => {
    const user = renderForm()
    await fillDetails(user, { nxtwave: 'No' })
    await user.type(emailInput(), 'asha@example.com')

    expect(verifyButton()).toBeInTheDocument()
    expect(createButton()).toBeDisabled()
  })

  it('switch off: keeps the email field but hides Verify and the code step', () => {
    config.emailRequired = false
    renderForm()

    expect(emailInput()).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Email code' })).not.toBeInTheDocument()
  })

  it('switch off: signs up without a code, opening the session with the email at submit', async () => {
    config.emailRequired = false
    const user = renderForm()
    await user.type(emailInput(), 'Asha@Example.com')
    await fillDetails(user, { nxtwave: 'No' })

    // Nothing is sent until Create account.
    expect(authV2Api.registerStart).not.toHaveBeenCalled()
    expect(createButton()).toBeEnabled()
    await user.click(createButton())

    expect(await screen.findByText('Student home')).toBeInTheDocument()
    expect(authV2Api.registerStart).toHaveBeenCalledWith({ email: 'asha@example.com' })
    expect(authV2Api.sendEmailOtp).not.toHaveBeenCalled()
    expect(authV2Api.verifyEmailOtp).not.toHaveBeenCalled()
    expect(authV2Api.registerComplete.mock.calls[0][0]).toMatchObject({
      session_id: 'sess-1',
      email: 'asha@example.com',
      is_nxtwave_student: false,
    })
  })

  it('switch off: still needs a valid email', async () => {
    config.emailRequired = false
    const user = renderForm()
    await fillDetails(user, { nxtwave: 'No' })
    await user.type(emailInput(), 'asha@example')

    expect(createButton()).toBeDisabled()
  })

  it('switch off: an expired session is opened again on the next try', async () => {
    config.emailRequired = false
    authV2Api.registerComplete.mockRejectedValueOnce(apiError('SESSION_EXPIRED'))
    authV2Api.registerStart
      .mockResolvedValueOnce({ session_id: 'sess-1' })
      .mockResolvedValueOnce({ session_id: 'sess-2' })
    const user = renderForm()
    await user.type(emailInput(), 'asha@example.com')
    await fillDetails(user, { nxtwave: 'No' })

    await user.click(createButton())
    expect(
      await screen.findByText('Your session expired. Select Create account again.'),
    ).toBeInTheDocument()

    await user.click(createButton())
    expect(await screen.findByText('Student home')).toBeInTheDocument()
    expect(authV2Api.registerStart).toHaveBeenCalledTimes(2)
    expect(authV2Api.registerComplete.mock.calls[1][0].session_id).toBe('sess-2')
  })

  it('switch off: says to reload when the auth service still wants the code', async () => {
    config.emailRequired = false
    authV2Api.registerComplete.mockRejectedValueOnce(apiError('NOT_VERIFIED'))
    const user = renderForm()
    await user.type(emailInput(), 'asha@example.com')
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    expect(
      await screen.findByText(
        'Email verification is needed now. Reload the page and verify your email.',
      ),
    ).toBeInTheDocument()
  })
})

describe('StudentRegisterForm: after sign-up', () => {
  // What /auth-v2/register/complete answers: the login body with the access token.
  const SIGNED_UP = {
    user_id: 'u1',
    email: 'asha@example.com',
    name: 'Asha Rao',
    role: 'student',
    profile_completed: false,
    access_token: 'abc',
    csrf_token: 'csrf-v2',
  }

  beforeEach(() => {
    authV2Api.registerComplete.mockResolvedValue(SIGNED_UP)
  })

  it('continues signed in, straight to Complete profile, never the login page', async () => {
    continueAuthV2Session.mockResolvedValue({ role: 'student', profile_completed: false })
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    expect(await screen.findByText('Complete profile page')).toBeInTheDocument()
    // The session starts from the sign-up response, as after a login.
    expect(continueAuthV2Session).toHaveBeenCalledWith(SIGNED_UP)
    expect(screen.queryByText('Login page')).not.toBeInTheDocument()
  })

  it('goes to the home page when the profile is already complete', async () => {
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    expect(await screen.findByText('Student home')).toBeInTheDocument()
  })

  it('shows the login page only when the new session was refused', async () => {
    continueAuthV2Session.mockResolvedValue(null)
    const user = renderForm()
    await verifyEmail(user)
    await fillDetails(user, { nxtwave: 'No' })
    await user.click(createButton())

    expect(await screen.findByText('Login page')).toBeInTheDocument()
  })
})
