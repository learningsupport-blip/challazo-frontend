import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import StudentHackathonCard from '../StudentHackathonCard'
import ParticipationPanel from '../ParticipationPanel'
import HackathonDetailPage from '../../../pages/admin/HackathonDetailPage'
import { hackathonsApi } from '../../../api/hackathons'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module is mocked: no test reaches a backend.
vi.mock('../../../api/client', () => ({ api: {}, request: vi.fn(), download: vi.fn(), setCsrfToken: vi.fn() }))
vi.mock('../../../api/hackathons', () => ({
  hackathonsApi: {
    get: vi.fn(),
    register: vi.fn(),
    participation: vi.fn(),
    enrollSolo: vi.fn(),
    createTeam: vi.fn(),
    joinTeam: vi.fn(),
    roundLeaderboard: vi.fn(),
  },
}))
vi.mock('../../../api/evaluationRequirements', () => ({
  evaluationRequirementsApi: { list: vi.fn().mockResolvedValue([]) },
}))
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn() }))
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { role: 'student' } }) }))

function apiError(code, extra = {}) {
  return Object.assign(new Error('Request failed'), {
    code,
    data: { detail: { code, message: 'Request failed', ...extra } },
  })
}

const BASE = {
  id: 'h1',
  name: 'Spring Build',
  description: '<p>About it</p>',
  start_date: '2026-12-01',
  end_date: '2026-12-31',
  themes: [],
  prizes: {},
}
const REGISTER_OPEN = { registration_required: true, is_registered: false, is_eligible: true, not_eligible_reason: null }
const REGISTERED = { registration_required: true, is_registered: true, is_eligible: true, not_eligible_reason: null }
const notEligible = (reason) => ({
  registration_required: true,
  is_registered: false,
  is_eligible: false,
  not_eligible_reason: reason,
})
// Saved before registration existed: the API sends registration_required false.
const OLD = { registration_required: false, is_registered: false, is_eligible: true, not_eligible_reason: null }

/** One open team round (no dates, so the schedule cannot close it). */
const TEAM_ROUND = { title: 'Round 1', published: true, round_status: 'open' }
const CHOOSE_ROLE = {
  enrolled: false,
  pending_action: 'choose_role',
  team_size_mode: 'multi',
  min_team_size: 2,
  max_team_size: 4,
}

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  window.scrollTo = vi.fn()
  hackathonsApi.register.mockResolvedValue({ id: 'h1_u1', hackathon_id: 'h1', user_id: 'u1' })
  hackathonsApi.participation.mockResolvedValue(CHOOSE_ROLE)
})

function renderCard(fields) {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <StudentHackathonCard hackathon={{ ...BASE, ...fields }} />
    </MemoryRouter>,
  )
  return user
}

describe('Student card: registration', () => {
  it('shows Register when eligible and not registered, and switches to Registered', async () => {
    const user = renderCard(REGISTER_OPEN)
    await user.click(screen.getByRole('button', { name: 'Register' }))
    expect(hackathonsApi.register).toHaveBeenCalledWith('h1')
    expect(await screen.findByText('Registered')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
  })

  it('shows the Registered badge', () => {
    renderCard(REGISTERED)
    expect(screen.getByText('Registered')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
  })

  it.each([
    ['PRODUCT_NOT_ELIGIBLE', "This hackathon isn't open to your program"],
    ['CAMPUS_NOT_ELIGIBLE', 'This hackathon is only for selected campuses'],
    ['BATCH_NOT_ELIGIBLE', 'This hackathon is only for selected batches'],
  ])('explains %s without a Register button', (reason, text) => {
    renderCard(notEligible(reason))
    expect(screen.getByText("You're not eligible for this hackathon")).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
  })

  it('shows not eligible when the register call is refused', async () => {
    hackathonsApi.register.mockRejectedValue(apiError('NOT_ELIGIBLE', { reason: 'BATCH_NOT_ELIGIBLE' }))
    const user = renderCard(REGISTER_OPEN)
    await user.click(screen.getByRole('button', { name: 'Register' }))
    expect(await screen.findByText('This hackathon is only for selected batches')).toBeInTheDocument()
  })

  it('shows nothing new for an old hackathon', () => {
    renderCard(OLD)
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
    expect(screen.queryByText('Registered')).not.toBeInTheDocument()
    expect(screen.queryByText(/not eligible/)).not.toBeInTheDocument()
  })
})

describe('Participation: blocked until registered', () => {
  it('disables team choices with a hint while locked', async () => {
    render(<ParticipationPanel hackathonId="h1" round={TEAM_ROUND} locked />)
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'I am Team Member' })).toBeDisabled()
    expect(screen.getByText('Register to take part')).toBeInTheDocument()
  })

  it('disables solo enroll while locked', async () => {
    hackathonsApi.participation.mockResolvedValue({ enrolled: false, pending_action: 'solo_enroll', team_size_mode: 'single' })
    render(<ParticipationPanel hackathonId="h1" round={TEAM_ROUND} locked />)
    expect(await screen.findByRole('button', { name: /Enroll/ })).toBeDisabled()
  })

  it('shows the right message when the backend asks for registration', async () => {
    hackathonsApi.participation.mockResolvedValue({ enrolled: false, pending_action: 'solo_enroll', team_size_mode: 'single' })
    hackathonsApi.enrollSolo.mockRejectedValue(apiError('REGISTRATION_REQUIRED'))
    const user = userEvent.setup()
    render(<ParticipationPanel hackathonId="h1" round={TEAM_ROUND} />)
    await user.click(await screen.findByRole('button', { name: /Enroll/ }))
    expect(await screen.findByText('Register for this hackathon to take part.')).toBeInTheDocument()
  })

  it('shows the reason when the backend says not eligible', async () => {
    hackathonsApi.participation.mockResolvedValue({ enrolled: false, pending_action: 'solo_enroll', team_size_mode: 'single' })
    hackathonsApi.enrollSolo.mockRejectedValue(apiError('NOT_ELIGIBLE', { reason: 'CAMPUS_NOT_ELIGIBLE' }))
    const user = userEvent.setup()
    render(<ParticipationPanel hackathonId="h1" round={TEAM_ROUND} />)
    await user.click(await screen.findByRole('button', { name: /Enroll/ }))
    expect(
      await screen.findByText(
        "You're not eligible for this hackathon. This hackathon is only for selected campuses.",
      ),
    ).toBeInTheDocument()
  })
})

describe('Detail page: registration', () => {
  function renderDetail(fields) {
    hackathonsApi.get.mockResolvedValue({ ...BASE, timeline: [TEAM_ROUND], ...fields })
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/hackathons/h1']}>
        <Routes>
          <Route path="/hackathons/:hackathonId" element={<HackathonDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
    return user
  }

  it('locks team actions until the student registers, then unlocks them', async () => {
    const user = renderDetail(REGISTER_OPEN)
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Register' }))
    expect(await screen.findByText('Registered')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'I am Team Leader' })).toBeEnabled())
    expect(screen.queryByText('Register to take part')).not.toBeInTheDocument()
  })

  it('shows the not eligible message and keeps actions locked', async () => {
    renderDetail(notEligible('PRODUCT_NOT_ELIGIBLE'))
    expect(await screen.findByText("You're not eligible for this hackathon")).toBeInTheDocument()
    expect(screen.getByText("This hackathon isn't open to your program")).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeDisabled()
  })

  it('works as before for an old hackathon', async () => {
    renderDetail(OLD)
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
    expect(screen.queryByText('Register to take part')).not.toBeInTheDocument()
  })

  it('works as before once registered', async () => {
    renderDetail(REGISTERED)
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeEnabled()
    expect(screen.getByText('Registered')).toBeInTheDocument()
  })
})
