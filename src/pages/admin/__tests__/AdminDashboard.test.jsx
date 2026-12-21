import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AdminDashboard from '../AdminDashboard'
import { adminApi } from '../../../api/admin'
import { hackathonsApi } from '../../../api/hackathons'
import { clearQueryCache } from '../../../lib/queryCache'

// The API is mocked: no test reaches a backend.
vi.mock('../../../api/admin', () => ({ adminApi: { getOverview: vi.fn() } }))
vi.mock('../../../api/hackathons', () => ({ hackathonsApi: { list: vi.fn() } }))
vi.mock('../../../api/client', () => ({ api: {}, setCsrfToken: vi.fn() }))

// Super Admin: every quick action shows.
const auth = { user: { role: 'super_admin' } }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

const OVERVIEW = {
  total_users: 12,
  student_count: 9,
  evaluator_count: 3,
  pending_count: 0,
  pending_evaluators: [],
}
const HACKATHONS = [
  { id: 'h1', name: 'Spring Build Sprint', start_date: '2026-12-10', end_date: '2026-12-20' },
]

function renderPage() {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <AdminDashboard />
    </MemoryRouter>,
  )
  return user
}

const metrics = () => screen.getByRole('region', { name: 'Platform metrics' })

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  hackathonsApi.list.mockResolvedValue(HACKATHONS)
})

describe('Admin overview', () => {
  it('shows the counts', async () => {
    adminApi.getOverview.mockResolvedValue(OVERVIEW)
    renderPage()
    expect(await within(metrics()).findByText('12')).toBeInTheDocument()
    expect(within(metrics()).getByText('Total users')).toBeInTheDocument()
    expect(screen.queryByText('Unable to load overview')).not.toBeInTheDocument()
  })

  it('shows the error with Try again when the overview fails, and the rest still works', async () => {
    adminApi.getOverview
      .mockRejectedValueOnce(new Error('Server error'))
      .mockResolvedValueOnce(OVERVIEW)
    const user = renderPage()

    expect(await screen.findByText('Unable to load overview')).toBeInTheDocument()
    expect(screen.getByText('Server error')).toBeInTheDocument()
    // No overview counts, but hackathons and quick actions are still there.
    expect(within(metrics()).queryByText('Total users')).not.toBeInTheDocument()
    expect(await screen.findAllByText('Spring Build Sprint')).not.toHaveLength(0)
    expect(within(metrics()).getByText('Hackathons')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Invite Users' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'System Settings' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await within(metrics()).findByText('12')).toBeInTheDocument()
    expect(screen.queryByText('Unable to load overview')).not.toBeInTheDocument()
    expect(adminApi.getOverview).toHaveBeenCalledTimes(2)
  })

  it('shows the error when the overview answers with nothing', async () => {
    adminApi.getOverview.mockResolvedValue(null)
    renderPage()

    expect(await screen.findByText('Unable to load overview')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(await screen.findAllByText('Spring Build Sprint')).not.toHaveLength(0)
  })
})
