import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import VerificationDialog from '../VerificationDialog'
import VerificationGate from '../VerificationGate'
import { authApi } from '../../../api/auth'
import { authV2Api } from '../../../api/authV2'

// Every API module the popup touches is mocked: no test reaches a backend.
vi.mock('../../../api/auth', () => ({
  authApi: { sendEmailOtp: vi.fn(), verifyEmailOtp: vi.fn(), me: vi.fn() },
}))
vi.mock('../../../api/authV2', () => ({
  authV2Api: {
    verificationStart: vi.fn(),
    sendEmailOtp: vi.fn(),
    verifyEmailOtp: vi.fn(),
    verificationComplete: vi.fn(),
  },
}))
vi.mock('../../../api/client', () => ({ api: {}, setCsrfToken: vi.fn() }))

// A staff user as AuthContext holds it: permissions from the backend,
// verification_due from the auth service.
const STAFF = {
  id: 'u1',
  email: 'admin@nxtwave.co.in',
  role: 'admin',
  permissions: ['submissions'],
  email_verified: false,
  verification_due: { email: true, mobile: false },
}

const auth = { user: STAFF, setUser: vi.fn(), refresh: vi.fn(), logout: vi.fn() }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

/** A rejected API call shaped like ApiError: `{ code, data: { detail } }`. */
function apiError(code, message = code) {
  return Object.assign(new Error(message), { code, data: { detail: { code, message } } })
}

async function verifyCode(user) {
  await user.click(await screen.findByRole('button', { name: 'Verify' }))
  await user.click(await screen.findByLabelText('Email code, digit 1 of 6'))
  await user.paste('123456')
  await user.click(screen.getByRole('button', { name: 'Confirm code' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  auth.user = STAFF
  authV2Api.verificationStart.mockResolvedValue({ session_id: 'v-1', email: STAFF.email })
  authV2Api.sendEmailOtp.mockResolvedValue({ message: 'Verification code sent' })
  authV2Api.verifyEmailOtp.mockResolvedValue({ email_verified: true })
  authV2Api.verificationComplete.mockResolvedValue({
    id: 'auth-service-id',
    email: STAFF.email,
    role: 'admin',
    permissions: [],
    email_verified: true,
    verification_due: { email: false, mobile: false },
  })
})

describe('Verify your account popup', () => {
  it('starts, sends and checks the code, and finishes on the auth service', async () => {
    const user = userEvent.setup()
    render(<VerificationDialog />)

    expect(await screen.findByRole('heading', { name: 'Verify your account' })).toBeInTheDocument()
    expect(authV2Api.verificationStart).toHaveBeenCalledTimes(1)

    await verifyCode(user)

    await waitFor(() => expect(authV2Api.verificationComplete).toHaveBeenCalledWith('v-1'))
    expect(authV2Api.sendEmailOtp).toHaveBeenCalledWith({ session_id: 'v-1', email: STAFF.email })
    expect(authV2Api.verifyEmailOtp).toHaveBeenCalledWith({ session_id: 'v-1', code: '123456' })
    // Nothing goes to the backend's old routes.
    expect(authApi.sendEmailOtp).not.toHaveBeenCalled()
    expect(authApi.verifyEmailOtp).not.toHaveBeenCalled()
  })

  it('merges only verification_due and email_verified into the signed-in user', async () => {
    const user = userEvent.setup()
    render(<VerificationDialog />)
    await verifyCode(user)

    await waitFor(() => expect(auth.setUser).toHaveBeenCalled())
    const update = auth.setUser.mock.calls[0][0]
    expect(update(STAFF)).toEqual({
      ...STAFF,
      email_verified: true,
      verification_due: { email: false, mobile: false },
    })
    // The permissions and id from the backend are kept.
    expect(update(STAFF).permissions).toEqual(['submissions'])
    expect(update(STAFF).id).toBe('u1')
  })

  it('shows a start failure with Try again, which starts again', async () => {
    authV2Api.verificationStart.mockRejectedValueOnce(new Error('Network down'))
    const user = userEvent.setup()
    render(<VerificationDialog />)

    expect(await screen.findByText('Network down')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('button', { name: 'Verify' })).toBeInTheDocument()
    expect(authV2Api.verificationStart).toHaveBeenCalledTimes(2)
  })

  it('re-reads the account when there is nothing left to verify', async () => {
    authV2Api.verificationStart.mockRejectedValue(apiError('ALREADY_VERIFIED'))
    render(<VerificationDialog />)

    await waitFor(() => expect(auth.refresh).toHaveBeenCalled())
  })

  it('says to finish the code first when complete answers NOT_VERIFIED', async () => {
    authV2Api.verificationComplete.mockRejectedValue(apiError('NOT_VERIFIED'))
    const user = userEvent.setup()
    render(<VerificationDialog />)
    await verifyCode(user)

    expect(await screen.findByText('Finish the verification above first.')).toBeInTheDocument()
    expect(auth.setUser).not.toHaveBeenCalled()
  })
})

describe('Verification gate', () => {
  it('opens the popup while verification_due.email is set, for any role', async () => {
    auth.user = { ...STAFF, role: 'student' }
    render(<VerificationGate />)

    expect(await screen.findByRole('heading', { name: 'Verify your account' })).toBeInTheDocument()
  })

  it('stays closed when nothing is due', () => {
    auth.user = { ...STAFF, verification_due: { email: false, mobile: false } }
    render(<VerificationGate />)

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(authV2Api.verificationStart).not.toHaveBeenCalled()
  })
})
