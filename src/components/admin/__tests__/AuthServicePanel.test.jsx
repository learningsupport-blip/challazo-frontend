import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AuthServicePanel from '../AuthServicePanel'
import { adminApi } from '../../../api/admin'

// The settings API is mocked: no test reaches a backend.
vi.mock('../../../api/admin', () => ({
  adminApi: {
    getAuthServiceSetting: vi.fn(),
    updateAuthServiceSetting: vi.fn(),
    syncAuthServiceCatalog: vi.fn(),
  },
}))

/** A rejected API call shaped like ApiError: `{ status, code, message }`. */
const apiError = (status, code, message) => Object.assign(new Error(message), { status, code })
// A pattern: while it runs, the button's spinner adds its own label to the name.
const syncButton = () => screen.findByRole('button', { name: /Sync catalog to auth service/ })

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

  it('syncs the catalog and shows the counts', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: false })
    let finish
    adminApi.syncAuthServiceCatalog.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const user = userEvent.setup()
    render(<AuthServicePanel />)

    await user.click(await syncButton())
    expect(adminApi.syncAuthServiceCatalog).toHaveBeenCalledTimes(1)
    // No second sync while one is running.
    expect(await syncButton()).toBeDisabled()

    finish({ message: 'Catalog sent to the auth service', products: 4, universities: 1, batches: 12 })
    expect(
      await screen.findByText(
        'Sent 4 products, 1 university and 12 batches to the auth service.',
      ),
    ).toBeInTheDocument()
    expect(await syncButton()).toBeEnabled()
  })

  it('explains AUTH_SERVICE_NOT_CONFIGURED', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: false })
    adminApi.syncAuthServiceCatalog.mockRejectedValue(
      apiError(400, 'AUTH_SERVICE_NOT_CONFIGURED', 'AUTH_SERVICE_URL is not set on this server'),
    )
    const user = userEvent.setup()
    render(<AuthServicePanel />)

    await user.click(await syncButton())
    expect(
      await screen.findByText(
        'The auth service is not set up on this server, so nothing was sent. (AUTH_SERVICE_URL is not set on this server)',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/^Sent /)).not.toBeInTheDocument()
  })

  it('explains AUTH_SERVICE_SYNC_FAILED, and a later sync clears it', async () => {
    adminApi.getAuthServiceSetting.mockResolvedValue({ use_auth_service: true })
    adminApi.syncAuthServiceCatalog
      .mockRejectedValueOnce(apiError(502, 'AUTH_SERVICE_SYNC_FAILED', 'Connection refused'))
      .mockResolvedValueOnce({ products: 1, universities: 2, batches: 1 })
    const user = userEvent.setup()
    render(<AuthServicePanel />)

    await user.click(await syncButton())
    const failed =
      'The auth service refused the catalog or could not be reached. (Connection refused)'
    expect(await screen.findByText(failed)).toBeInTheDocument()

    await user.click(await syncButton())
    expect(
      await screen.findByText('Sent 1 product, 2 universities and 1 batch to the auth service.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(failed)).not.toBeInTheDocument()
  })

  it('shows a load error', async () => {
    adminApi.getAuthServiceSetting.mockRejectedValue(new Error('Server down'))
    render(<AuthServicePanel />)

    expect(await screen.findByText('Server down')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
