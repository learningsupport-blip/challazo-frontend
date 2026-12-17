import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import StudentProfileForm from '../StudentProfileForm'
import { authApi } from '../../../api/auth'
import { authV2Api } from '../../../api/authV2'
import { batchesApi, universitiesApi } from '../../../api/universities'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module the popup touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    authApi: {
      registrationConfig: vi.fn(),
      studentProfileStart: vi.fn(),
      studentProfileComplete: vi.fn(),
      registerStart: vi.fn(),
      sendEmailOtp: vi.fn(),
      verifyEmailOtp: vi.fn(),
      verifyPhoneToken: vi.fn(),
    },
  }
})
vi.mock('../../../api/universities', () => ({
  universitiesApi: { list: vi.fn() },
  batchesApi: { list: vi.fn() },
}))
vi.mock('../../../api/authV2', () => ({
  authV2Api: { studentProfileStart: vi.fn(), studentProfileComplete: vi.fn() },
}))
const session = { newService: false }
vi.mock('../../../api/client', () => ({
  api: {},
  setCsrfToken: vi.fn(),
  hasAuthV2Session: () => session.newService,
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
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn() }))

const auth = { user: null, refresh: vi.fn(), continueAuthV2Session: vi.fn(), logout: vi.fn() }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

const NIAT_USER = {
  role: 'student',
  email: 'asha@example.com',
  product_name: 'NIAT',
  product_category: 'NIAT',
  profile_completed: false,
}
const GENERAL_USER = { ...NIAT_USER, product_name: 'General', product_category: 'GENERAL' }
const NON_NIAT_USER = { ...NIAT_USER, product_name: 'CCBP 4.0 Academy', product_category: 'NON_NIAT' }

const CAMPUSES = [
  { id: 'u-hyd', name: 'NIAT Hyderabad', college_type: 'NIAT' },
  { id: 'u-other', name: 'Other College', college_type: 'NON_NIAT' },
  // No college type counts as NIAT.
  { id: 'u-chn', name: 'NIAT Chennai' },
]
const BATCHES = {
  'u-hyd': [
    { id: 'b-hyd-25', name: 'Hyderabad 2025' },
    { id: 'b-hyd-26', name: 'Hyderabad 2026' },
  ],
  'u-chn': [{ id: 'b-chn-25', name: 'Chennai 2025' }],
}

function apiError(code, message = code) {
  return Object.assign(new Error(message), { code, data: { detail: { code, message } } })
}

/** `mobileOtp` is the student mobile OTP switch in the registration config. */
function renderPopup(user, { mobileOtp = false } = {}) {
  auth.user = user
  authApi.registrationConfig.mockResolvedValue({
    student: { email_verification_enabled: true, mobile_verification_enabled: mobileOtp },
  })
  authApi.studentProfileStart.mockResolvedValue({
    session_id: 'profile-1',
    mobile_number: '+919876543210',
    mobile_verification_required: mobileOtp,
    product_category: user.product_category,
  })
  const events = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/complete-profile']}>
      <Routes>
        <Route path="/complete-profile" element={<StudentProfileForm />} />
        <Route path="/student" element={<p>Student home</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return events
}

const mobileInput = () => screen.findByLabelText(/Portal linked mobile number/)
const campusSelect = () => screen.getByLabelText(/^NIAT campus/)
const batchSelect = () => screen.getByLabelText(/^Batch/)
const niatIdInput = () => screen.getByLabelText(/^NIAT ID/)
const completeButton = () => screen.getByRole('button', { name: 'Complete profile' })
const fieldOf = (element) => element.closest('.field')

async function pickCampus(user, id) {
  await waitFor(() => expect(campusSelect()).toBeEnabled())
  await user.selectOptions(campusSelect(), id)
}

async function pickBatch(user, id) {
  await waitFor(() => expect(batchSelect()).toBeEnabled())
  await user.selectOptions(batchSelect(), id)
}

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  session.newService = false
  universitiesApi.list.mockResolvedValue(CAMPUSES)
  batchesApi.list.mockImplementation(async (universityId) => BATCHES[universityId] || [])
  authApi.studentProfileComplete.mockResolvedValue({ ...NIAT_USER, profile_completed: true })
  auth.refresh.mockResolvedValue({ ...NIAT_USER, profile_completed: true })
})

describe('StudentProfileForm: which fields show', () => {
  it('shows mobile, campus, batch and NIAT ID for a NIAT product', async () => {
    renderPopup(NIAT_USER)
    expect(await mobileInput()).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Complete your profile' })).toBeInTheDocument()
    expect(campusSelect()).toBeInTheDocument()
    expect(batchSelect()).toBeInTheDocument()
    expect(niatIdInput()).toHaveAttribute('placeholder', 'N25H05F9974')

    // NIAT campuses only.
    const campus = campusSelect()
    expect(await within(campus).findByRole('option', { name: 'NIAT Hyderabad' })).toBeInTheDocument()
    expect(within(campus).getByRole('option', { name: 'NIAT Chennai' })).toBeInTheDocument()
    expect(within(campus).queryByRole('option', { name: 'Other College' })).not.toBeInTheDocument()
  })

  it.each([
    ['General', GENERAL_USER],
    ['Non NIAT', NON_NIAT_USER],
  ])('shows only the mobile for a %s product', async (_label, user) => {
    renderPopup(user)
    expect(await mobileInput()).toBeInTheDocument()
    expect(screen.getByText(user.product_name)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^NIAT campus/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^Batch/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^NIAT ID/)).not.toBeInTheDocument()
    expect(universitiesApi.list).not.toHaveBeenCalled()
  })

  it('offers Log out as the only other way out', async () => {
    const user = renderPopup(GENERAL_USER)
    await mobileInput()
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Log out' }))
    expect(auth.logout).toHaveBeenCalled()
  })
})

describe('StudentProfileForm: campus and batch', () => {
  it('keeps batch disabled until a campus is picked and clears it when the campus changes', async () => {
    const user = renderPopup(NIAT_USER)
    await mobileInput()
    expect(batchSelect()).toBeDisabled()

    await pickCampus(user, 'u-hyd')
    await pickBatch(user, 'b-hyd-26')
    expect(batchSelect()).toHaveValue('b-hyd-26')
    expect(batchesApi.list.mock.calls.map(([id]) => id)).toEqual(['u-hyd'])

    await user.selectOptions(campusSelect(), 'u-chn')
    expect(batchSelect()).toHaveValue('')
    expect(
      await within(batchSelect()).findByRole('option', { name: 'Chennai 2025' }),
    ).toBeInTheDocument()
    expect(within(batchSelect()).queryByRole('option', { name: 'Hyderabad 2026' })).not.toBeInTheDocument()
  })
})

describe('StudentProfileForm: Complete profile', () => {
  it('sends mobile, campus, batch and NIAT ID for a NIAT product', async () => {
    const user = renderPopup(NIAT_USER)
    await user.type(await mobileInput(), '9876543210')
    await pickCampus(user, 'u-hyd')
    await pickBatch(user, 'b-hyd-25')
    await user.type(niatIdInput(), 'n25h05f9974')
    expect(completeButton()).toBeEnabled()
    await user.click(completeButton())

    await waitFor(() => expect(authApi.studentProfileComplete).toHaveBeenCalledTimes(1))
    expect(authApi.studentProfileStart).toHaveBeenCalledWith({ mobile_number: '+919876543210' })
    expect(authApi.studentProfileComplete).toHaveBeenCalledWith({
      session_id: 'profile-1',
      mobile_number: '+919876543210',
      university_id: 'u-hyd',
      batch_id: 'b-hyd-25',
      niat_id: 'N25H05F9974',
    })
    expect(await screen.findByText('Student home')).toBeInTheDocument()
  })

  it('sends only the mobile for a General product', async () => {
    auth.refresh.mockResolvedValue({ ...GENERAL_USER, profile_completed: true })
    const user = renderPopup(GENERAL_USER)
    const mobile = await mobileInput()
    expect(completeButton()).toBeDisabled()
    await user.type(mobile, '9876543210')
    await user.click(completeButton())

    await waitFor(() => expect(authApi.studentProfileComplete).toHaveBeenCalledTimes(1))
    expect(authApi.studentProfileComplete).toHaveBeenCalledWith({
      session_id: 'profile-1',
      mobile_number: '+919876543210',
    })
    expect(await screen.findByText('Student home')).toBeInTheDocument()
  })

  it('saves through the new auth service, with no mobile OTP, for its users', async () => {
    session.newService = true
    authV2Api.studentProfileStart.mockResolvedValue({
      session_id: 'v2-profile',
      mobile_number: '+919876543210',
      mobile_verification_required: false,
      product_category: 'GENERAL',
    })
    const saved = { ...GENERAL_USER, profile_completed: true, access_token: 'new' }
    authV2Api.studentProfileComplete.mockResolvedValue(saved)
    auth.continueAuthV2Session.mockResolvedValue({ ...GENERAL_USER, profile_completed: true })
    // The config still asks for the mobile OTP: the new service has none.
    const user = renderPopup(GENERAL_USER, { mobileOtp: true })
    const mobile = await mobileInput()
    expect(screen.queryByRole('button', { name: 'Send OTP' })).not.toBeInTheDocument()
    await user.type(mobile, '9876543210')
    await user.click(completeButton())

    await screen.findByText('Student home')
    // The auth service takes the 10 digits only, without +91.
    expect(authV2Api.studentProfileStart).toHaveBeenCalledWith({ mobile_number: '9876543210' })
    expect(authV2Api.studentProfileComplete).toHaveBeenCalledWith({
      session_id: 'v2-profile',
      mobile_number: '9876543210',
    })
    expect(authApi.studentProfileStart).not.toHaveBeenCalled()
    expect(authApi.studentProfileComplete).not.toHaveBeenCalled()
    // The save's new tokens and user carry the session on, straight to home.
    expect(auth.continueAuthV2Session).toHaveBeenCalledWith(saved)
    expect(auth.refresh).not.toHaveBeenCalled()
  })

  it('takes a NIAT student of the new auth service straight home after saving', async () => {
    session.newService = true
    authV2Api.studentProfileStart.mockResolvedValue({
      session_id: 'v2-profile',
      mobile_verification_required: false,
      product_category: 'NIAT',
    })
    const saved = { ...NIAT_USER, profile_completed: true, access_token: 'new' }
    authV2Api.studentProfileComplete.mockResolvedValue(saved)
    auth.continueAuthV2Session.mockResolvedValue({ ...NIAT_USER, profile_completed: true })
    const user = renderPopup(NIAT_USER)
    await user.type(await mobileInput(), '6305923644')
    await pickCampus(user, 'u-hyd')
    await pickBatch(user, 'b-hyd-25')
    await user.type(niatIdInput(), 'N25H05F9974')
    await user.click(completeButton())

    expect(await screen.findByText('Student home')).toBeInTheDocument()
    expect(authV2Api.studentProfileComplete).toHaveBeenCalledWith({
      session_id: 'v2-profile',
      mobile_number: '6305923644',
      university_id: 'u-hyd',
      batch_id: 'b-hyd-25',
      niat_id: 'N25H05F9974',
    })
    expect(auth.continueAuthV2Session).toHaveBeenCalledWith(saved)
  })

  it('fixes +91 and asks for exactly 10 digits for new auth service users', async () => {
    session.newService = true
    authV2Api.studentProfileStart.mockResolvedValue({
      session_id: 'v2-profile',
      mobile_verification_required: false,
      product_category: 'GENERAL',
    })
    authV2Api.studentProfileComplete.mockResolvedValue({ access_token: 'new', profile_completed: true })
    auth.continueAuthV2Session.mockResolvedValue({ ...GENERAL_USER, profile_completed: true })
    const user = renderPopup(GENERAL_USER)
    const mobile = await mobileInput()

    // +91 is shown as text, not a country picker.
    const country = within(fieldOf(mobile)).getByLabelText('Country code')
    expect(country.tagName).not.toBe('SELECT')
    expect(country).toHaveTextContent('+91')

    // 9 and 11 digits are not sent.
    await user.type(mobile, '987654321')
    expect(completeButton()).toBeDisabled()
    expect(screen.getByText('Enter your 10-digit mobile number.')).toBeInTheDocument()
    await user.type(mobile, '01')
    expect(completeButton()).toBeDisabled()
    expect(authV2Api.studentProfileStart).not.toHaveBeenCalled()

    await user.clear(mobile)
    await user.type(mobile, '6305923644')
    expect(completeButton()).toBeEnabled()
    await user.click(completeButton())

    await screen.findByText('Student home')
    expect(authV2Api.studentProfileComplete).toHaveBeenCalledWith({
      session_id: 'v2-profile',
      mobile_number: '6305923644',
    })
  })

  it('keeps the country picker and the full number for the old flow', async () => {
    const user = renderPopup(GENERAL_USER)
    const mobile = await mobileInput()
    expect(within(fieldOf(mobile)).getByLabelText('Country code').tagName).toBe('SELECT')
    await user.type(mobile, '6305923644')
    await user.click(completeButton())
    await waitFor(() => expect(authApi.studentProfileComplete).toHaveBeenCalledTimes(1))
    expect(authApi.studentProfileStart).toHaveBeenCalledWith({ mobile_number: '+916305923644' })
  })

  it('shows MOBILE_TAKEN under the mobile field when sending the OTP', async () => {
    const user = renderPopup(GENERAL_USER, { mobileOtp: true })
    authApi.studentProfileStart.mockRejectedValue(apiError('MOBILE_TAKEN'))
    const mobile = await mobileInput()
    await user.type(mobile, '9876543210')
    await user.click(screen.getByRole('button', { name: 'Send OTP' }))

    expect(
      await within(fieldOf(mobile)).findByText('That mobile number is already used by another account.'),
    ).toBeInTheDocument()
    expect(completeButton()).toBeDisabled()
  })

  it('shows MOBILE_TAKEN under the mobile field when saving', async () => {
    const user = renderPopup(GENERAL_USER)
    authApi.studentProfileStart.mockRejectedValue(apiError('MOBILE_TAKEN'))
    const mobile = await mobileInput()
    await user.type(mobile, '9876543210')
    await user.click(completeButton())

    expect(
      await within(fieldOf(mobile)).findByText('That mobile number is already used by another account.'),
    ).toBeInTheDocument()
    expect(authApi.studentProfileComplete).not.toHaveBeenCalled()
  })

  it('shows NIAT_ID_TAKEN under the NIAT ID field', async () => {
    authApi.studentProfileComplete.mockRejectedValue(apiError('NIAT_ID_TAKEN'))
    const user = renderPopup(NIAT_USER)
    await user.type(await mobileInput(), '9876543210')
    await pickCampus(user, 'u-hyd')
    await pickBatch(user, 'b-hyd-25')
    await user.type(niatIdInput(), 'N25H05F9974')
    await user.click(completeButton())

    expect(
      await within(fieldOf(niatIdInput())).findByText('That NIAT ID is already registered.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Student home')).not.toBeInTheDocument()
  })
})
