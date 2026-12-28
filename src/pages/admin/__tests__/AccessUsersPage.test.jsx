import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AccessUsersPage from '../access/AccessUsersPage'
import { accessApi } from '../../../api/access'
import { ApiError } from '../../../api/client'
import { clearQueryCache } from '../../../lib/queryCache'

// The access API is mocked: no test reaches a backend.
vi.mock('../../../api/access', async (importActual) => {
  const actual = await importActual()
  return {
    ...actual,
    accessApi: { users: vi.fn(), roles: vi.fn(), createUser: vi.fn(), updateUser: vi.fn() },
  }
})
const auth = { user: { email: 'super@nxtwave.co.in', role: 'super_admin' }, setUser: vi.fn() }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

const RULE_ERROR = 'Password must be at least 8 characters with a letter and a number'

function weakPassword(message) {
  return new ApiError(message, {
    status: 400,
    data: { detail: { code: 'WEAK_PASSWORD', message } },
  })
}

async function fillNewUser(user, password) {
  await user.click((await screen.findAllByRole('button', { name: 'Add user' }))[0])
  const dialog = await screen.findByRole('dialog')
  await user.type(within(dialog).getByLabelText(/^First name/), 'Asha')
  await user.type(within(dialog).getByLabelText(/^Last name/), 'Rao')
  await user.type(within(dialog).getByLabelText(/^Email/), 'asha@nxtwave.co.in')
  await user.type(within(dialog).getByLabelText(/^Password/), password)
  await user.selectOptions(within(dialog).getByLabelText(/^Role/), 'admin')
  await user.click(within(dialog).getByRole('button', { name: 'Add user' }))
  return dialog
}

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  accessApi.users.mockResolvedValue([])
  accessApi.roles.mockResolvedValue([{ id: 'admin', name: 'Admin', assignable: true }])
})

describe('Application Managed Users: new user password', () => {
  it('describes the real rule', async () => {
    const user = userEvent.setup()
    render(<AccessUsersPage />, { wrapper: MemoryRouter })
    await user.click((await screen.findAllByRole('button', { name: 'Add user' }))[0])

    expect(
      await screen.findByText(
        'At least 8 characters, with a letter and a number. Share it with the person securely.',
      ),
    ).toBeInTheDocument()
  })

  it.each([
    ['no number', 'abcdefgh'],
    ['no letter', '12345678'],
    ['too short', 'abc12'],
  ])('refuses a password with %s before sending it', async (_label, password) => {
    const user = userEvent.setup()
    render(<AccessUsersPage />, { wrapper: MemoryRouter })

    const dialog = await fillNewUser(user, password)

    expect(within(dialog).getByText(RULE_ERROR)).toBeInTheDocument()
    expect(accessApi.createUser).not.toHaveBeenCalled()
  })

  it('shows the backend’s WEAK_PASSWORD reason under the password', async () => {
    accessApi.createUser.mockRejectedValue(
      weakPassword('Password must contain at least 1 letter and 1 number'),
    )
    const user = userEvent.setup()
    render(<AccessUsersPage />, { wrapper: MemoryRouter })

    const dialog = await fillNewUser(user, 'abcdef12')

    expect(
      await within(dialog).findByText('Password must contain at least 1 letter and 1 number'),
    ).toBeInTheDocument()
    expect(accessApi.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ password: 'abcdef12', role_id: 'admin' }),
    )
  })
})
