import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ChangePasswordPage from '../ChangePasswordPage'
import { authV2Api } from '../../../api/authV2'
import { ApiError, clearAuthV2Session } from '../../../api/client'

// The API is mocked: no test reaches a backend.
vi.mock('../../../api/authV2', () => ({ authV2Api: { changePassword: vi.fn() } }))
vi.mock('../../../api/client', async (importActual) => {
  const actual = await importActual()
  return { ...actual, clearCsrfToken: vi.fn(), clearAuthV2Session: vi.fn() }
})
const setUser = vi.fn()
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ setUser }) }))

function renderPage() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/settings/password']}>
      <Routes>
        <Route path="/settings/password" element={<ChangePasswordPage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  )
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

  it('changes it on the auth service, then signs out and goes to login', async () => {
    authV2Api.changePassword.mockResolvedValue({
      message: 'Password changed successfully. Please log in again.',
    })
    const user = renderPage()
    await fill(user, 'abcdef12')

    await user.click(submit())

    expect(authV2Api.changePassword).toHaveBeenCalledWith({
      current_password: 'oldpass1',
      new_password: 'abcdef12',
      confirm_new_password: 'abcdef12',
    })
    expect(
      await screen.findByText('Password changed successfully. Please log in again.'),
    ).toBeInTheDocument()
    expect(await screen.findByText('Login page', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(clearAuthV2Session).toHaveBeenCalled()
    expect(setUser).toHaveBeenCalledWith(null)
  })

  it('shows a wrong current password and stays signed in', async () => {
    authV2Api.changePassword.mockRejectedValue(
      new ApiError('Current password is incorrect', {
        status: 401,
        data: { detail: { code: 'CURRENT_PASSWORD_INCORRECT', message: 'Current password is incorrect' } },
      }),
    )
    const user = renderPage()
    await fill(user, 'abcdef12')

    await user.click(submit())

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument()
    expect(submit()).toBeEnabled()
    expect(clearAuthV2Session).not.toHaveBeenCalled()
    expect(setUser).not.toHaveBeenCalled()
  })

  it('shows a WEAK_PASSWORD reason under the new password', async () => {
    const message = 'Password must contain at least 1 letter and 1 number'
    authV2Api.changePassword.mockRejectedValue(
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

  it('shows a 422 VALIDATION_ERROR on the new password under that field', async () => {
    const message = 'new_password: Password must be at most 128 characters'
    authV2Api.changePassword.mockRejectedValue(
      new ApiError(message, {
        status: 422,
        data: { detail: { code: 'VALIDATION_ERROR', message } },
      }),
    )
    const user = renderPage()
    await fill(user, 'abcdef12')

    await user.click(submit())

    const shown = await screen.findByText('Password must be at most 128 characters')
    expect(shown.closest('.field')).toContainElement(screen.getByLabelText(/^New password/))
    expect(screen.queryByText(message)).not.toBeInTheDocument()
  })
})
