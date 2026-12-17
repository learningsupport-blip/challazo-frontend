import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AuthServicePanel from '../AuthServicePanel'
import { adminApi } from '../../../api/admin'

// The settings API is mocked: no test reaches a backend.
vi.mock('../../../api/admin', () => ({
  adminApi: { getAuthServiceSetting: vi.fn(), updateAuthServiceSetting: vi.fn() },
}))

const toggle = () => screen.findByRole('checkbox', { name: /Use new auth service/ })
const saveButton = () => screen.getByRole('button', { name: 'Save' })

beforeEach(() => {
  vi.clearAllMocks()
})

describe('AuthServicePanel', () => {
  it('shows the saved value, the note, and Save disabled until it changes', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: false })
    render(<AuthServicePanel />)

    expect(await toggle()).not.toBeChecked()
    expect(
      screen.getByText('Changes sign-up and login for everyone. You can turn it off any time.'),
    ).toBeInTheDocument()
    expect(saveButton()).toBeDisabled()
  })

  it('turns it on and saves', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: false })
    adminApi.updateAuthServiceSetting.mockResolvedValue({ use_auth_service: true })
    const user = userEvent.setup()
    render(<AuthServicePanel />)

    await user.click(await toggle())
    expect(saveButton()).toBeEnabled()
    await user.click(saveButton())

    expect(adminApi.updateAuthServiceSetting).toHaveBeenCalledWith({ use_auth_service: true })
    expect(await screen.findByText('New auth service is on.')).toBeInTheDocument()
    expect(await toggle()).toBeChecked()
    expect(saveButton()).toBeDisabled()
  })

  it('turns it off again', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: true })
    adminApi.updateAuthServiceSetting.mockResolvedValue({ use_auth_service: false })
    const user = userEvent.setup()
    render(<AuthServicePanel />)

    await user.click(await toggle())
    await user.click(saveButton())

    expect(adminApi.updateAuthServiceSetting).toHaveBeenCalledWith({ use_auth_service: false })
    expect(await screen.findByText('New auth service is off.')).toBeInTheDocument()
  })

  it('keeps the choice and shows the error when saving fails', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: false })
    adminApi.updateAuthServiceSetting.mockRejectedValue(new Error('Not allowed'))
    const user = userEvent.setup()
    render(<AuthServicePanel />)

    await user.click(await toggle())
    await user.click(saveButton())

    expect(await screen.findByText('Not allowed')).toBeInTheDocument()
    expect(await toggle()).toBeChecked()
    expect(saveButton()).toBeEnabled()
  })

  it('shows a load error', async () => {
    adminApi.getAuthServiceSetting.mockRejectedValue(new Error('Server down'))
    render(<AuthServicePanel />)

    expect(await screen.findByText('Server down')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
