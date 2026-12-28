import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ProfileCompletionPage from '../ProfileCompletionPage'
import { authApi } from '../../../api/auth'
import { hasAuthV2Session, refreshAuthV2Session } from '../../../api/client'

// Every API module the page touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return { ...actual, authApi: { profileStart: vi.fn(), profileComplete: vi.fn() } }
})
vi.mock('../../../api/authV2', () => ({ authV2Api: {} }))
vi.mock('../../../api/client', () => ({
  api: {},
  setCsrfToken: vi.fn(),
  clearCsrfToken: vi.fn(),
  hasAuthV2Session: vi.fn(),
  refreshAuthV2Session: vi.fn(),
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
// Both checks switched off, so the test goes straight to saving.
vi.mock('../../../hooks/useRegistrationConfig', () => ({
  useRegistrationConfig: () => ({ ready: true, emailRequired: false, phoneRequired: false }),
}))

const STAFF = { email: 'new.admin@nxtwave.co.in', role: 'admin', profile_completed: false }
const auth = { user: STAFF, refresh: vi.fn(), logout: vi.fn() }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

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

async function saveProfile(user) {
  // The page's MobileField has no id, so its label is not tied to the input.
  await user.type(screen.getByPlaceholderText('9876543210'), '9876543210')
  await user.type(screen.getByLabelText(/^Employee ID/), 'emp42')
  await user.click(screen.getByRole('button', { name: 'Save and continue' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  authApi.profileStart.mockResolvedValue({ session_id: 'p-1' })
  authApi.profileComplete.mockResolvedValue({ profile_completed: true })
  refreshAuthV2Session.mockResolvedValue(true)
  auth.refresh.mockResolvedValue({ ...STAFF, profile_completed: true })
})

describe('Staff first-login profile', () => {
  it('new-service staff: saves on /auth/profile/*, then gets a new token before reading the user', async () => {
    hasAuthV2Session.mockReturnValue(true)
    const user = renderPage()

    await saveProfile(user)

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authApi.profileComplete).toHaveBeenCalledWith(
      expect.objectContaining({ session_id: 'p-1', employee_id: 'EMP42' }),
    )
    expect(refreshAuthV2Session).toHaveBeenCalledTimes(1)
    expect(authApi.profileComplete.mock.invocationCallOrder[0]).toBeLessThan(
      refreshAuthV2Session.mock.invocationCallOrder[0],
    )
    expect(refreshAuthV2Session.mock.invocationCallOrder[0]).toBeLessThan(
      auth.refresh.mock.invocationCallOrder[0],
    )
  })

  it('Firebase staff: saves the same way, with no token refresh', async () => {
    hasAuthV2Session.mockReturnValue(false)
    const user = renderPage()

    await saveProfile(user)

    expect(await screen.findByText('Admin home')).toBeInTheDocument()
    expect(authApi.profileComplete).toHaveBeenCalledTimes(1)
    expect(refreshAuthV2Session).not.toHaveBeenCalled()
    expect(auth.refresh).toHaveBeenCalledTimes(1)
  })
})
