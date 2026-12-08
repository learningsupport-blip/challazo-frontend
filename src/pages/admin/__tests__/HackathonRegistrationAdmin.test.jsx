import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import HackathonFormPage from '../HackathonFormPage'
import RegistrationSettingsPanel from '../../../components/hackathons/RegistrationSettingsPanel'
import RegistrationsPanel from '../../../components/hackathons/RegistrationsPanel'
import DraftsInbox from '../../../components/hackathons/DraftsInbox'
import { hackathonsApi } from '../../../api/hackathons'
import { productsApi } from '../../../api/products'
import { batchesApi, universitiesApi } from '../../../api/universities'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module is mocked: no test reaches a backend.
vi.mock('../../../api/client', () => ({ api: {}, request: vi.fn(), download: vi.fn(), setCsrfToken: vi.fn() }))
vi.mock('../../../api/hackathons', () => ({
  hackathonsApi: {
    getDraft: vi.fn(),
    patchDraft: vi.fn(),
    publishDraft: vi.fn(),
    deleteDraft: vi.fn(),
    uploadDraftBanner: vi.fn(),
    publishRound: vi.fn(),
    registrationSettings: vi.fn(),
    updateRegistrationSettings: vi.fn(),
    registrations: vi.fn(),
    exportRegistrations: vi.fn(),
  },
}))
vi.mock('../../../api/products', async (importActual) => ({
  ...(await importActual()),
  productsApi: { adminList: vi.fn(), list: vi.fn() },
}))
vi.mock('../../../api/universities', () => ({
  universitiesApi: { list: vi.fn() },
  batchesApi: { list: vi.fn() },
}))
vi.mock('../../../api/evaluationRequirements', () => ({
  evaluationRequirementsApi: { list: vi.fn().mockResolvedValue([]) },
}))
vi.mock('../../../api/themes', () => ({
  themesApi: { list: vi.fn().mockResolvedValue([{ id: 't1', name: 'Health' }]) },
}))
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn() }))
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { role: 'admin' } }) }))

const PRODUCTS = [
  { id: 'p-niat', name: 'NIAT Program', category: 'NIAT', is_active: true },
  { id: 'p-acad', name: 'Academy', category: 'NON_NIAT', is_active: true },
]
const UNIVERSITIES = [
  { id: 'u-hyd', name: 'NIAT', location: 'Hyderabad', display_label: 'NIAT, Hyderabad', college_type: 'NIAT' },
  { id: 'u-chn', name: 'NIAT', location: 'Chennai', display_label: 'NIAT, Chennai', college_type: 'NIAT' },
  { id: 'u-out', name: 'Other College', location: 'Pune', display_label: 'Other College, Pune', college_type: 'Non NIAT' },
]
const BATCHES = {
  'u-hyd': [
    { id: 'b-1', university_id: 'u-hyd', name: '2024-2028' },
    { id: 'b-3', university_id: 'u-hyd', name: '2026-2030' },
  ],
  'u-chn': [{ id: 'b-2', university_id: 'u-chn', name: '2025-2029' }],
}
const CAMPUSES = [
  {
    ...UNIVERSITIES[0],
    batches: [
      { id: 'b-1', name: '2024-2028' },
      { id: 'b-3', name: '2026-2030' },
    ],
  },
  { ...UNIVERSITIES[1], batches: [{ id: 'b-2', name: '2025-2029' }] },
]

/** A draft with every section filled, resting on the banner step. */
const DRAFT = {
  id: 'd1',
  name: 'Spring Build',
  description: '<p>About it</p>',
  start_date: '2026-12-10',
  end_date: '2026-12-20',
  start_time: '00:00',
  end_time: '23:59',
  guidelines: '<p>Rules</p>',
  evaluator_guidelines: '<p>Judge fairly</p>',
  prizes: { winner: '100', first_runner_up: '50', second_runner_up: '25' },
  theme_ids: ['t1'],
  timeline: [{ title: 'Round 1', start_date: '2026-12-10', end_date: '2026-12-20' }],
  current_step: 'banner',
  completed_steps: ['basics', 'guidelines', 'themes', 'timeline', 'prizes'],
  all_products: true,
  product_ids: [],
}

function apiError(code, message = 'Request failed') {
  return Object.assign(new Error(message), { code, data: { detail: { code, message } } })
}

const settingsPayload = (overrides = {}) => ({
  hackathon_id: 'h1',
  registration_required: true,
  eligible_university_ids: [],
  eligible_batch_ids: [],
  all_products: true,
  product_ids: [],
  products: PRODUCTS,
  universities: CAMPUSES,
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  window.scrollTo = vi.fn()
  productsApi.adminList.mockResolvedValue(PRODUCTS)
  universitiesApi.list.mockResolvedValue(UNIVERSITIES)
  batchesApi.list.mockImplementation(async (id) => BATCHES[id] || [])
  hackathonsApi.getDraft.mockResolvedValue(DRAFT)
  hackathonsApi.patchDraft.mockResolvedValue({})
  hackathonsApi.publishDraft.mockResolvedValue({ id: 'h1' })
  hackathonsApi.updateRegistrationSettings.mockResolvedValue(settingsPayload())
  hackathonsApi.registrationSettings.mockResolvedValue(settingsPayload())
})

function renderWizard() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/admin/hackathons/create?draftId=d1']}>
      <Routes>
        <Route path="/admin/hackathons/create" element={<HackathonFormPage draftFlow />} />
        <Route path="/hackathons/:id" element={<p>Hackathon page</p>} />
        <Route path="/admin/hackathons/:id/settings" element={<p>Settings page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return user
}

const checkbox = (name) => screen.getByRole('checkbox', { name })
const saveAndContinue = (user) => user.click(screen.getByRole('button', { name: /Save and continue/ }))

describe('Create wizard: Who can join', () => {
  it('shows campuses and batches only when NIAT is among the products', async () => {
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /NIAT Program/ })

    // All products includes NIAT.
    expect(checkbox(/All NIAT campuses/)).toBeInTheDocument()
    expect(checkbox(/Registration required/)).toBeChecked()
    expect(screen.getByText(/can see the hackathon but can.t register/)).toBeInTheDocument()

    await user.click(checkbox(/All products/))
    await user.click(checkbox(/Academy/))
    expect(screen.queryByRole('checkbox', { name: /All NIAT campuses/ })).not.toBeInTheDocument()

    await user.click(checkbox(/NIAT Program/))
    expect(checkbox(/All NIAT campuses/)).toBeInTheDocument()
  })

  it('offers only NIAT campuses, and batches follow the selected campuses', async () => {
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })

    expect(screen.queryByRole('checkbox', { name: /Other College/ })).not.toBeInTheDocument()
    // Every campus: batches of both, grouped by campus.
    expect(screen.getByRole('group', { name: 'NIAT, Hyderabad' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'NIAT, Chennai' })).toBeInTheDocument()

    await user.click(checkbox(/All NIAT campuses/))
    await user.click(checkbox(/Hyderabad/))
    expect(checkbox(/2024-2028/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /2025-2029/ })).not.toBeInTheDocument()
  })

  it('saves the step on the draft like the others, then publishes with no extra call', async () => {
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })

    // Banner → Who can join.
    await saveAndContinue(user)
    await waitFor(() => expect(hackathonsApi.patchDraft).toHaveBeenCalledTimes(1))
    expect(hackathonsApi.patchDraft.mock.calls[0][1]).toMatchObject({ current_step: 'who_can_join' })

    await user.click(checkbox(/All products/))
    await user.click(checkbox(/NIAT Program/))
    await user.click(checkbox(/All NIAT campuses/))
    await user.click(checkbox(/Hyderabad/))
    await user.click(checkbox(/All batches/))
    await user.click(checkbox(/2024-2028/))
    await user.click(checkbox(/Registration required/))

    await saveAndContinue(user)
    await waitFor(() => expect(hackathonsApi.patchDraft).toHaveBeenCalledTimes(2))
    expect(hackathonsApi.patchDraft).toHaveBeenLastCalledWith('d1', {
      all_products: false,
      product_ids: ['p-niat'],
      registration_required: false,
      eligible_university_ids: ['u-hyd'],
      eligible_batch_ids: ['b-1'],
      current_step: 'review',
      completed_steps: ['basics', 'guidelines', 'themes', 'timeline', 'prizes', 'banner', 'who_can_join'],
    })

    await user.click(screen.getByRole('button', { name: 'Publish hackathon' }))
    expect(await screen.findByText('Hackathon page')).toBeInTheDocument()
    expect(hackathonsApi.publishDraft).toHaveBeenCalledWith('d1')
    expect(hackathonsApi.updateRegistrationSettings).not.toHaveBeenCalled()
  })

  it('loads the saved choices back when a draft is reopened', async () => {
    hackathonsApi.getDraft.mockResolvedValue({
      ...DRAFT,
      current_step: 'who_can_join',
      all_products: false,
      product_ids: ['p-niat'],
      registration_required: false,
      eligible_university_ids: ['u-hyd'],
      eligible_batch_ids: ['b-1'],
    })
    renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })

    // It resumes on the Who can join step.
    expect(screen.getByRole('button', { current: 'step' })).toHaveTextContent('Who can join')
    expect(checkbox(/All products/)).not.toBeChecked()
    expect(checkbox(/NIAT Program/)).toBeChecked()
    expect(checkbox(/Academy/)).not.toBeChecked()
    expect(checkbox(/Registration required/)).not.toBeChecked()
    expect(checkbox(/Hyderabad/)).toBeChecked()
    expect(checkbox(/Chennai/)).not.toBeChecked()
    expect(checkbox(/2024-2028/)).toBeChecked()
    expect(checkbox(/2026-2030/)).not.toBeChecked()
  })

  it('shows a 422 from saving the step as a clear message', async () => {
    hackathonsApi.patchDraft.mockResolvedValueOnce({}).mockRejectedValueOnce(apiError('BATCH_NOT_IN_CAMPUSES'))
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    await saveAndContinue(user)
    await saveAndContinue(user)
    expect(
      await screen.findByText('Each selected batch must belong to one of the selected campuses.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { current: 'step' })).toHaveTextContent('Who can join')
  })

  it('returns to Who can join when publish is refused for a campus', async () => {
    hackathonsApi.publishDraft.mockRejectedValue(apiError('CAMPUS_NOT_NIAT'))
    hackathonsApi.getDraft.mockResolvedValue({ ...DRAFT, current_step: 'review' })
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    await user.click(screen.getByRole('button', { name: 'Publish hackathon' }))
    expect(await screen.findByText('Pick NIAT campuses only.')).toBeInTheDocument()
    expect(screen.getByRole('button', { current: 'step' })).toHaveTextContent('Who can join')
    expect(screen.queryByText('Hackathon page')).not.toBeInTheDocument()
  })
})

describe('Drafts checklist', () => {
  it('lists Who can join and marks it done', () => {
    render(
      <MemoryRouter>
        <DraftsInbox
          drafts={[{ id: 'd1', name: 'Spring Build', current_step: 'review', completed_steps: ['basics', 'who_can_join'] }]}
        />
      </MemoryRouter>,
    )
    const checklist = screen.getByRole('list', { name: 'Sections completed' })
    const step = within(checklist).getByTitle('Who can join')
    expect(step).toHaveClass('is-done')
    expect(within(checklist).getByTitle('Banner')).not.toHaveClass('is-done')
  })
})

describe('Settings: Registration panel', () => {
  function renderPanel() {
    const user = userEvent.setup()
    render(<RegistrationSettingsPanel hackathonId="h1" />)
    return user
  }

  it('loads saved settings and hides campuses when NIAT is not selected', async () => {
    hackathonsApi.registrationSettings.mockResolvedValue(
      settingsPayload({ all_products: false, product_ids: ['p-acad'], registration_required: false }),
    )
    const user = renderPanel()
    await screen.findByRole('checkbox', { name: /Academy/ })
    expect(checkbox(/Academy/)).toBeChecked()
    expect(checkbox(/Registration required/)).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: /All NIAT campuses/ })).not.toBeInTheDocument()

    await user.click(checkbox(/NIAT Program/))
    expect(checkbox(/All NIAT campuses/)).toBeInTheDocument()
  })

  it('saves the full body', async () => {
    hackathonsApi.registrationSettings.mockResolvedValue(
      settingsPayload({ eligible_university_ids: ['u-chn'], eligible_batch_ids: ['b-2'] }),
    )
    const user = renderPanel()
    await screen.findByRole('checkbox', { name: /Chennai/ })
    expect(checkbox(/Chennai/)).toBeChecked()
    expect(checkbox(/Hyderabad/)).not.toBeChecked()

    await user.click(checkbox(/Hyderabad/))
    await user.click(screen.getByRole('button', { name: 'Save registration' }))
    await waitFor(() =>
      expect(hackathonsApi.updateRegistrationSettings).toHaveBeenCalledWith('h1', {
        registration_required: true,
        all_products: true,
        product_ids: [],
        // Every campus is now checked, so it is saved as "all".
        eligible_university_ids: [],
        eligible_batch_ids: ['b-2'],
      }),
    )
    expect(await screen.findByText('Registration settings saved.')).toBeInTheDocument()
  })

  it.each([
    ['CAMPUS_NOT_NIAT', 'Pick NIAT campuses only.'],
    ['UNKNOWN_BATCH', 'One of the selected batches no longer exists. Reload and pick again.'],
    ['BATCH_NOT_IN_CAMPUSES', 'Each selected batch must belong to one of the selected campuses.'],
    ['INVALID_PRODUCTS', 'One of the selected products is not valid. Reload and pick again.'],
  ])('shows %s as a clear message', async (code, message) => {
    hackathonsApi.updateRegistrationSettings.mockRejectedValue(apiError(code))
    const user = renderPanel()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    await user.click(screen.getByRole('button', { name: 'Save registration' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
  })
})

describe('Admin: Registrations list', () => {
  const ROWS = Array.from({ length: 20 }, (_, index) => ({
    id: `r-${index}`,
    name: `Student ${index + 1}`,
    email: `s${index + 1}@example.com`,
    product_name: 'NIAT Program',
    university: 'NIAT, Hyderabad',
    batch_name: '2024-2028',
    registered_at: '2026-12-08T10:00:00+05:30',
  }))

  beforeEach(() => {
    hackathonsApi.registrations.mockImplementation(async (_id, filters) => ({
      items: filters.page === 2 ? [{ ...ROWS[0], id: 'r-p2', name: 'Page Two Student' }] : ROWS,
      total: 45,
      page: filters.page,
      page_size: 20,
    }))
    hackathonsApi.exportRegistrations.mockResolvedValue('registrations.csv')
  })

  function renderList() {
    const user = userEvent.setup()
    render(<RegistrationsPanel hackathonId="h1" />)
    return user
  }

  it('shows the table, total and columns', async () => {
    renderList()
    expect(await screen.findByText('Student 1')).toBeInTheDocument()
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(['Name', 'Email', 'Product', 'Campus', 'Batch', 'Registered on'])
    expect(screen.getByText('45')).toBeInTheDocument()
    expect(screen.getByText(/registered/, { selector: 'p' })).toHaveTextContent('45 registered')
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
  })

  it('pages through the list', async () => {
    const user = renderList()
    await screen.findByText('Student 1')
    expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /Next/ }))
    expect(await screen.findByText('Page Two Student')).toBeInTheDocument()
    expect(hackathonsApi.registrations).toHaveBeenLastCalledWith('h1', {
      page: 2,
      page_size: 20,
      university_id: '',
      batch_id: '',
    })
  })

  it('filters by campus and batch, and exports with the same filters', async () => {
    const user = renderList()
    await screen.findByText('Student 1')
    await screen.findByRole('option', { name: 'NIAT, Chennai' })

    await user.selectOptions(screen.getByLabelText('Campus'), 'u-hyd')
    const batchSelect = screen.getByLabelText('Batch')
    // Only the chosen campus's batches.
    expect(within(batchSelect).getByRole('option', { name: '2024-2028' })).toBeInTheDocument()
    expect(within(batchSelect).queryByRole('option', { name: '2025-2029' })).not.toBeInTheDocument()

    await user.selectOptions(batchSelect, 'b-1')
    await waitFor(() =>
      expect(hackathonsApi.registrations).toHaveBeenLastCalledWith('h1', {
        page: 1,
        page_size: 20,
        university_id: 'u-hyd',
        batch_id: 'b-1',
      }),
    )

    await user.click(screen.getByRole('button', { name: /Export CSV/ }))
    expect(hackathonsApi.exportRegistrations).toHaveBeenCalledWith('h1', {
      university_id: 'u-hyd',
      batch_id: 'b-1',
    })
  })
})
