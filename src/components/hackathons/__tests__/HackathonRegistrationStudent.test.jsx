import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import StudentHackathonCard from '../StudentHackathonCard'
import ParticipationPanel from '../ParticipationPanel'
import HackathonDetailPage from '../../../pages/admin/HackathonDetailPage'
import HackathonsPage from '../../../pages/admin/HackathonsPage'
import { hackathonsApi } from '../../../api/hackathons'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module is mocked: no test reaches a backend.
vi.mock('../../../api/client', () => ({ api: {}, request: vi.fn(), download: vi.fn(), setCsrfToken: vi.fn() }))
vi.mock('../../../api/hackathons', () => ({
  hackathonsApi: {
    get: vi.fn(),
    list: vi.fn(),
    listDrafts: vi.fn(),
    register: vi.fn(),
    cancelRegistration: vi.fn(),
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
  hackathonsApi.cancelRegistration.mockResolvedValue(undefined)
  hackathonsApi.participation.mockResolvedValue(CHOOSE_ROLE)
})

/** The card's main button text (a span inside the card link). */
function cardAction() {
  return screen.getByText(/^(View & register|Continue to hackathon|View details|View hackathon)$/)
}

function renderCard(fields) {
  render(
    <MemoryRouter>
      <StudentHackathonCard hackathon={{ ...BASE, ...fields }} />
    </MemoryRouter>,
  )
}

describe('Student card: registration', () => {
  it('shows View & register when eligible and not registered, with no button that registers', () => {
    renderCard(REGISTER_OPEN)
    expect(cardAction()).toHaveTextContent('View & register')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText('Registered')).not.toBeInTheDocument()
  })

  it('does not register when View & register is clicked; it opens the hackathon', async () => {
    renderCard(REGISTER_OPEN)
    const user = userEvent.setup()
    await user.click(screen.getByText('View & register'))
    expect(hackathonsApi.register).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Spring Build' })).toHaveAttribute('href', '/hackathons/h1')
  })

  it('shows the Registered badge', () => {
    renderCard(REGISTERED)
    expect(screen.getByText('Registered')).toBeInTheDocument()
    expect(screen.queryByText('View & register')).not.toBeInTheDocument()
  })

  it('shows Registered the same size as Continue to hackathon', () => {
    renderCard(REGISTERED)
    expect(screen.getByRole('status')).toHaveTextContent('Registered')
    expect(screen.getByRole('status')).toHaveClass('min-h-9', 'px-2!', 'text-[13px]', 'border-volt-edge')
    expect(cardAction()).toHaveTextContent('Continue to hackathon')
    expect(cardAction()).toHaveClass('min-h-9', 'px-2!', 'text-[13px]', 'bg-volt')
  })

  it.each([
    ['PRODUCT_NOT_ELIGIBLE', "This hackathon isn't open to your program"],
    ['CAMPUS_NOT_ELIGIBLE', 'This hackathon is only for selected campuses'],
    ['BATCH_NOT_ELIGIBLE', 'This hackathon is only for selected batches'],
  ])('explains %s without View & register', (reason, text) => {
    renderCard(notEligible(reason))
    expect(screen.getByText("You're not eligible for this hackathon")).toBeInTheDocument()
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.queryByText('View & register')).not.toBeInTheDocument()
    // A tinted warning box, and View details across the card.
    expect(screen.getByRole('status')).toHaveClass('bg-warning-soft')
    expect(cardAction()).toHaveClass('grow')
  })

  it('shows nothing new for an old hackathon', () => {
    renderCard(OLD)
    expect(screen.queryByText('View & register')).not.toBeInTheDocument()
    expect(screen.queryByText('Registered')).not.toBeInTheDocument()
    expect(screen.queryByText(/not eligible/)).not.toBeInTheDocument()
  })

  it('has no Cancel registration button on the card', () => {
    renderCard(REGISTERED)
    expect(screen.queryByRole('button', { name: 'Cancel registration' })).not.toBeInTheDocument()
  })
})

describe('Student card: one main action', () => {
  it.each([
    ['not registered', REGISTER_OPEN],
    ['registered', REGISTERED],
    ['not eligible', notEligible('CAMPUS_NOT_ELIGIBLE')],
    ['an old hackathon', OLD],
  ])('shows exactly one main action, sized the same, when %s', (_, fields) => {
    renderCard(fields)
    expect(screen.getAllByText(/^(View & register|Continue to hackathon|View details|View hackathon)$/)).toHaveLength(1)
    expect(cardAction()).toHaveClass('bg-volt', 'min-h-9', 'px-3.5', 'text-[13px]')
  })
})

describe('Student card: main button text', () => {
  it.each([
    ['not registered', REGISTER_OPEN, 'View & register'],
    ['registered', REGISTERED, 'Continue to hackathon'],
    ['not eligible', notEligible('CAMPUS_NOT_ELIGIBLE'), 'View details'],
    ['an old hackathon', OLD, 'View hackathon'],
  ])('reads right when %s', (_, fields, label) => {
    renderCard(fields)
    expect(cardAction()).toHaveTextContent(label)
  })

  it('keeps the same link to the hackathon', () => {
    renderCard(REGISTERED)
    expect(screen.getByRole('link', { name: 'Spring Build' })).toHaveAttribute('href', '/hackathons/h1')
  })
})

describe('Student card: registration limit', () => {
  const FULL = { ...REGISTER_OPEN, registration_full: true, spots_left: 0 }

  it('shows Registrations are full instead of View & register', () => {
    renderCard(FULL)
    expect(screen.getByText('Registrations are full')).toBeInTheDocument()
    expect(screen.queryByText('View & register')).not.toBeInTheDocument()
    expect(cardAction()).toHaveTextContent('View details')
  })

  it('still shows Registered to a registered student when full', () => {
    renderCard({ ...REGISTERED, registration_full: true, spots_left: 0 })
    expect(screen.getByText('Registered')).toBeInTheDocument()
    expect(screen.queryByText('Registrations are full')).not.toBeInTheDocument()
    expect(cardAction()).toHaveTextContent('Continue to hackathon')
  })

  it.each([
    [5, '5 spots left'],
    [1, '1 spot left'],
  ])('shows %i spots left next to View & register', (spots, text) => {
    renderCard({ ...REGISTER_OPEN, registration_full: false, spots_left: spots })
    expect(cardAction()).toHaveTextContent('View & register')
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it('shows no spots text without a limit', () => {
    renderCard({ ...REGISTER_OPEN, registration_full: false, spots_left: null })
    expect(screen.queryByText(/spots? left/)).not.toBeInTheDocument()
  })
})

describe('Hackathon list: same actions as the dashboard card', () => {
  async function renderList(fields) {
    hackathonsApi.list.mockResolvedValue([{ ...BASE, timeline: [TEAM_ROUND], ...fields }])
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <HackathonsPage />
      </MemoryRouter>,
    )
    await screen.findByText('Spring Build')
    return user
  }

  it('shows View & register as a link to the hackathon, and never registers', async () => {
    const user = await renderList(REGISTER_OPEN)
    const link = screen.getByRole('link', { name: 'View & register' })
    expect(link).toHaveAttribute('href', '/hackathons/h1')
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Explore' })).not.toBeInTheDocument()
    await user.click(link)
    expect(hackathonsApi.register).not.toHaveBeenCalled()
  })

  it('shows ✓ Registered and Continue to hackathon once registered', async () => {
    await renderList(REGISTERED)
    expect(screen.getByRole('status')).toHaveTextContent('Registered')
    expect(screen.getByRole('link', { name: 'Continue to hackathon' })).toHaveAttribute('href', '/hackathons/h1')
  })

  it('shows the not eligible note and View details', async () => {
    await renderList(notEligible('CAMPUS_NOT_ELIGIBLE'))
    expect(screen.getByRole('status')).toHaveClass('bg-warning-soft')
    expect(screen.getByText('This hackathon is only for selected campuses')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View details' })).toHaveAttribute('href', '/hackathons/h1')
  })

  it('keeps Explore for an old hackathon', async () => {
    await renderList(OLD)
    expect(screen.getByRole('link', { name: 'Explore' })).toHaveAttribute('href', '/hackathons/h1')
    expect(screen.queryByRole('link', { name: 'View & register' })).not.toBeInTheDocument()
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
    // The Register box goes; only Cancel registration stays, at the end.
    expect(await screen.findByRole('button', { name: 'Cancel registration' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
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

  it('shows only Cancel registration, at the end of the page, once registered', async () => {
    renderDetail(REGISTERED)
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeEnabled()
    expect(screen.queryByText('Registered')).not.toBeInTheDocument()
    const cancel = screen.getByRole('button', { name: 'Cancel registration' })
    // After the last section on the page.
    const guidelines = screen.getByText('Guidelines of The Event')
    expect(guidelines.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('cancels after Yes and goes back to Register with actions locked', async () => {
    const user = renderDetail(REGISTERED)
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: 'Cancel registration' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Cancel your registration for this hackathon?')
    await user.click(within(dialog).getByRole('button', { name: 'Yes' }))

    expect(hackathonsApi.cancelRegistration).toHaveBeenCalledWith('h1')
    expect(await screen.findByRole('button', { name: 'Register' })).toBeInTheDocument()
    expect(screen.queryByText('Registered')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'I am Team Leader' })).toBeDisabled())
  })

  it('shows Cancel registration in the warning style', async () => {
    renderDetail(REGISTERED)
    const cancel = await screen.findByRole('button', { name: 'Cancel registration' })
    expect(cancel).toHaveClass('text-missing', 'border-missing', 'hover:bg-missing', 'hover:text-white')
  })

  it('does nothing when the student picks No', async () => {
    const user = renderDetail(REGISTERED)
    await user.click(await screen.findByRole('button', { name: 'Cancel registration' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'No' }))
    expect(hackathonsApi.cancelRegistration).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel registration' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
  })

  it('explains REGISTRATION_IN_USE and stays registered', async () => {
    hackathonsApi.cancelRegistration.mockRejectedValue(apiError('REGISTRATION_IN_USE'))
    const user = renderDetail(REGISTERED)
    await user.click(await screen.findByRole('button', { name: 'Cancel registration' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes' }))
    expect(
      await screen.findByText("You can't cancel after joining a team or submitting."),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel registration' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'I am Team Leader' })).toBeEnabled()
  })
})

describe('Detail page: registration limit', () => {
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

  it('shows Registrations are full with no Register button, actions locked', async () => {
    renderDetail({ ...REGISTER_OPEN, registration_full: true, spots_left: 0 })
    expect(await screen.findByText('Registrations are full')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'I am Team Leader' })).toBeDisabled()
  })

  it('shows spots left next to Register', async () => {
    renderDetail({ ...REGISTER_OPEN, registration_full: false, spots_left: 3 })
    expect(await screen.findByRole('button', { name: 'Register' })).toBeInTheDocument()
    expect(screen.getByText('3 spots left')).toBeInTheDocument()
  })

  it('shows full and loads the hackathon again on REGISTRATIONS_FULL', async () => {
    hackathonsApi.get
      .mockResolvedValueOnce({ ...BASE, timeline: [TEAM_ROUND], ...REGISTER_OPEN, registration_full: false, spots_left: 1 })
      .mockResolvedValue({ ...BASE, timeline: [TEAM_ROUND], ...REGISTER_OPEN, registration_full: true, spots_left: 0 })
    hackathonsApi.register.mockRejectedValue(apiError('REGISTRATIONS_FULL'))
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/hackathons/h1']}>
        <Routes>
          <Route path="/hackathons/:hackathonId" element={<HackathonDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
    await user.click(await screen.findByRole('button', { name: 'Register' }))
    expect(await screen.findByText('Registrations are full')).toBeInTheDocument()
    await waitFor(() => expect(hackathonsApi.get).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument()
    expect(screen.queryByText('1 spot left')).not.toBeInTheDocument()
  })
})

describe('Detail page: documents link', () => {
  function renderDetail(fields) {
    hackathonsApi.get.mockResolvedValue({ ...BASE, timeline: [TEAM_ROUND], ...OLD, ...fields })
    render(
      <MemoryRouter initialEntries={['/hackathons/h1']}>
        <Routes>
          <Route path="/hackathons/:hackathonId" element={<HackathonDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('shows Documents in a new tab when set', async () => {
    renderDetail({ documents_url: 'https://docs.google.com/document/d/abc' })
    const link = await screen.findByRole('link', { name: 'Documents' })
    expect(link).toHaveAttribute('href', 'https://docs.google.com/document/d/abc')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it.each([['empty', ''], ['missing', undefined]])('shows nothing when %s', async (_, value) => {
    renderDetail({ documents_url: value })
    expect(await screen.findByRole('heading', { name: 'Spring Build' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Documents' })).not.toBeInTheDocument()
  })
})
