import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import ChangePasswordPage from '../ChangePasswordPage'
import { authApi } from '../../../api/auth'
import { ApiError } from '../../../api/client'

// The API is mocked: no test reaches a backend.
vi.mock('../../../api/auth', async (importActual) => {
  const actual = await importActual()
  return { ...actual, authApi: { changePassword: vi.fn() } }
})
vi.mock('../../../api/client', async (importActual) => {
  const actual = await importActual()
  return { ...actual, clearCsrfToken: vi.fn() }
})
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ setUser: vi.fn() }) }))

function renderPage() {
  const user = userEvent.setup()
  render(<ChangePasswordPage />, { wrapper: MemoryRouter })
  return user
}

async function fill(user, newPassword) {
  await user.type(screen.getByLabelText(/^Current password/), 'oldpass1')
  await user.type(screen.getByLabelText(/^New password/), newPassword)
  await user.type(screen.getByLabelText(/^Confirm new password/), newPassword)
}

const submit = () => screen.getByRole('button', { name: 'Change password' })

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Change password', () => {
  it('describes the real rule', () => {
    renderPage()
    expect(screen.getByText('At least 8 characters, with a letter and a number')).toBeInTheDocument()
  })

  it.each([
    ['no number', 'abcdefgh'],
    ['no letter', '12345678'],
    ['too short', 'abc12'],
  ])('keeps Change password off for a password with %s', async (_label, password) => {
    const user = renderPage()
    await fill(user, password)
    expect(submit()).toBeDisabled()
  })

  it('sends a password that follows the rule', async () => {
    authApi.changePassword.mockResolvedValue({ message: 'Password changed.' })
    const user = renderPage()
    await fill(user, 'abcdef12')

    await user.click(submit())

    expect(authApi.changePassword).toHaveBeenCalledWith({
      current_password: 'oldpass1',
      new_password: 'abcdef12',
      confirm_new_password: 'abcdef12',
    })
  })

  it('shows the backend’s WEAK_PASSWORD reason under the new password', async () => {
    const message = 'Password must contain at least 1 letter and 1 number'
    authApi.changePassword.mockRejectedValue(
      new ApiError(message, { status: 400, data: { detail: { code: 'WEAK_PASSWORD', message } } }),
    )
    const user = renderPage()
    await fill(user, 'abcdef12')

    await user.click(submit())

    // Under the field only, not repeated in the form alert.
    expect(await screen.findAllByText(message)).toHaveLength(1)
    expect(screen.getByText(message).closest('.field')).toContainElement(
      screen.getByLabelText(/^New password/),
    )
  })
})
