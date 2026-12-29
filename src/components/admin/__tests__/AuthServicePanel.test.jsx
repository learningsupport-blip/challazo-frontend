import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AuthServicePanel from '../AuthServicePanel'
import { adminApi } from '../../../api/admin'

// The settings API is mocked: no test reaches a backend.
vi.mock('../../../api/admin', () => ({
  adminApi: { syncAuthServiceCatalog: vi.fn() },
}))

/** A rejected API call shaped like ApiError: `{ status, code, message }`. */
const apiError = (status, code, message) => Object.assign(new Error(message), { status, code })
// A pattern: while it runs, the button's spinner adds its own label to the name.
const syncButton = () => screen.findByRole('button', { name: /Sync catalog to auth service/ })

beforeEach(() => {
  vi.clearAllMocks()
})

describe('AuthServicePanel', () => {
  it('has no switch, only Sync catalog', async () => {
    render(<AuthServicePanel />)

    expect(await syncButton()).toBeEnabled()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('syncs the catalog and shows the counts', async () => {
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
})
