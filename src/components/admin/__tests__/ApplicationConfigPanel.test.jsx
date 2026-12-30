import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ApplicationConfigPanel from '../ApplicationConfigPanel'
import { adminApi } from '../../../api/admin'

// The settings API is mocked: no test reaches a backend.
vi.mock('../../../api/admin', () => ({
  adminApi: {
    getRegistrationSettings: vi.fn(),
    updateRegistrationSettings: vi.fn(),
    releaseVerification: vi.fn(),
  },
}))

const STORED = {
  student: { email_verification_enabled: true, mobile_verification_enabled: true },
  evaluator: { email_verification_enabled: true, mobile_verification_enabled: false },
  application_access: { email_verification_enabled: false, mobile_verification_enabled: true },
  pending_count: 3,
  released_count: 1,
}

beforeEach(() => {
  vi.clearAllMocks()
  adminApi.getRegistrationSettings.mockResolvedValue(STORED)
  adminApi.updateRegistrationSettings.mockImplementation(async (body) => ({ ...STORED, ...body }))
})

describe('ApplicationConfigPanel', () => {
  it('shows one Email switch per group and no Mobile number switch', async () => {
    render(<ApplicationConfigPanel />)

    expect(await screen.findAllByRole('checkbox')).toHaveLength(3)
    expect(screen.queryByText('Mobile number')).not.toBeInTheDocument()
    expect(screen.getAllByText('Email')).toHaveLength(3)
  })

  it('saves the email switches and sends the stored mobile flags back unchanged', async () => {
    const user = userEvent.setup()
    render(<ApplicationConfigPanel />)
    const [student] = await screen.findAllByRole('checkbox')

    await user.click(student)
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(adminApi.updateRegistrationSettings).toHaveBeenCalledWith({
      student: { email_verification_enabled: false, mobile_verification_enabled: true },
      evaluator: { email_verification_enabled: true, mobile_verification_enabled: false },
      application_access: { email_verification_enabled: false, mobile_verification_enabled: true },
    })
    expect(await screen.findByText('Application config saved.')).toBeInTheDocument()
  })
})
