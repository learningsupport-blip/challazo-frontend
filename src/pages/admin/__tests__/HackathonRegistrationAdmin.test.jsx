import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import HackathonFormPage from '../HackathonFormPage'
import RegistrationSettingsPanel from '../../../components/hackathons/RegistrationSettingsPanel'
import RegistrationsPanel from '../../../components/hackathons/RegistrationsPanel'
import DraftsInbox from '../../../components/hackathons/DraftsInbox'
import HackathonForm from '../../../components/hackathons/HackathonForm'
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
    removeRegistration: vi.fn(),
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
      max_registrations: null,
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

describe('Registration limit', () => {
  const maxField = () => screen.getByLabelText('Maximum registrations')

  it('saves the limit with the Who can join step', async () => {
    hackathonsApi.getDraft.mockResolvedValue({ ...DRAFT, current_step: 'who_can_join' })
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    expect(maxField()).toHaveValue(null)
    expect(screen.getByText('Leave empty for no limit.')).toBeInTheDocument()

    await user.type(maxField(), '50')
    await saveAndContinue(user)
    await waitFor(() => expect(hackathonsApi.patchDraft).toHaveBeenCalledTimes(1))
    expect(hackathonsApi.patchDraft.mock.calls[0][1]).toMatchObject({
      max_registrations: 50,
      current_step: 'review',
    })
  })

  it('loads a saved limit when a draft is reopened', async () => {
    hackathonsApi.getDraft.mockResolvedValue({ ...DRAFT, current_step: 'who_can_join', max_registrations: 30 })
    renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    expect(maxField()).toHaveValue(30)
  })

  it('refuses a limit below 1 on the step', async () => {
    hackathonsApi.getDraft.mockResolvedValue({ ...DRAFT, current_step: 'who_can_join' })
    const user = renderWizard()
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    await user.type(maxField(), '0')
    expect(screen.getByText('Enter a whole number of 1 or more, or leave it empty')).toBeInTheDocument()
    await saveAndContinue(user)
    expect(hackathonsApi.patchDraft).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { current: 'step' })).toHaveTextContent('Who can join')
  })

  it('saves and clears the limit in Settings → Registration', async () => {
    hackathonsApi.registrationSettings.mockResolvedValue(
      settingsPayload({ max_registrations: 100, registered_count: 12 }),
    )
    const user = userEvent.setup()
    render(<RegistrationSettingsPanel hackathonId="h1" />)
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    expect(maxField()).toHaveValue(100)

    await user.clear(maxField())
    await user.type(maxField(), '120')
    await user.click(screen.getByRole('button', { name: 'Save registration' }))
    await waitFor(() => expect(hackathonsApi.updateRegistrationSettings).toHaveBeenCalledTimes(1))
    expect(hackathonsApi.updateRegistrationSettings.mock.calls[0][1]).toMatchObject({ max_registrations: 120 })

    await user.clear(maxField())
    await user.click(screen.getByRole('button', { name: 'Save registration' }))
    await waitFor(() => expect(hackathonsApi.updateRegistrationSettings).toHaveBeenCalledTimes(2))
    expect(hackathonsApi.updateRegistrationSettings.mock.calls[1][1]).toMatchObject({ max_registrations: null })
  })

  it('shows MAX_BELOW_CURRENT with the current count', async () => {
    hackathonsApi.registrationSettings
      .mockResolvedValueOnce(settingsPayload({ max_registrations: 100, registered_count: 40 }))
      // Read again after the refusal: two more students registered meanwhile.
      .mockResolvedValueOnce(settingsPayload({ max_registrations: 100, registered_count: 42 }))
    hackathonsApi.updateRegistrationSettings.mockRejectedValue(apiError('MAX_BELOW_CURRENT'))
    const user = userEvent.setup()
    render(<RegistrationSettingsPanel hackathonId="h1" />)
    await screen.findByRole('checkbox', { name: /Hyderabad/ })
    await user.clear(maxField())
    await user.type(maxField(), '10')
    await user.click(screen.getByRole('button', { name: 'Save registration' }))
    expect(
      await screen.findByText("Already 42 students registered. The limit can't be lower than that."),
    ).toBeInTheDocument()
    expect(maxField()).toHaveAttribute('aria-invalid', 'true')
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
        max_registrations: null,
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
    hackathonsApi.removeRegistration.mockResolvedValue(undefined)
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
    expect(headers).toEqual(['Name', 'Email', 'Product', 'Campus', 'Batch', 'Registered on', 'Actions'])
    expect(screen.getByText('45')).toBeInTheDocument()
    expect(screen.getByText(/registered/, { selector: 'p' })).toHaveTextContent('45 registered')
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
  })

  it('shows the count against the limit when there is one', async () => {
    hackathonsApi.registrations.mockResolvedValue({
      items: ROWS,
      total: 20,
      page: 1,
      page_size: 20,
      registered_count: 45,
      max_registrations: 100,
    })
    renderList()
    await screen.findByText('Student 1')
    expect(screen.getByText(/registered/, { selector: 'p' })).toHaveTextContent('45 / 100 registered')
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

describe('Admin: remove a registration', () => {
  const ROW = (fields) => ({
    product_name: 'NIAT Program',
    university: 'NIAT, Hyderabad',
    batch_name: '2024-2028',
    registered_at: '2026-12-08T10:00:00+05:30',
    has_team: false,
    has_enrollment: false,
    has_submission: false,
    can_remove: true,
    ...fields,
  })
  const ASHA = ROW({ id: 'h1_u1', user_id: 'u1', name: 'Asha', email: 'asha@example.com' })
  const RAVI = ROW({
    id: 'h1_u2',
    user_id: 'u2',
    name: 'Ravi',
    email: 'ravi@example.com',
    has_team: true,
    has_enrollment: true,
    can_remove: false,
  })
  // Enrolled solo: no team, no submission, but the backend still says no.
  const MEERA = ROW({
    id: 'h1_u3',
    user_id: 'u3',
    name: 'Meera',
    email: 'meera@example.com',
    has_enrollment: true,
    can_remove: false,
  })
  const IN_USE_HINT = "Can't remove: student has already joined a team, enrolled or submitted."

  let rows
  beforeEach(() => {
    rows = [ASHA, RAVI, MEERA]
    hackathonsApi.registrations.mockImplementation(async () => ({
      items: rows,
      total: rows.length,
      page: 1,
      page_size: 20,
    }))
    hackathonsApi.removeRegistration.mockImplementation(async (_id, userId) => {
      rows = rows.filter((row) => row.user_id !== userId)
    })
  })

  function renderList() {
    const user = userEvent.setup()
    render(<RegistrationsPanel hackathonId="h1" />)
    return user
  }

  const removeButton = (name) => screen.getByRole('button', { name: `Remove ${name}'s registration` })

  it('confirms, calls the API, and reloads the list and count', async () => {
    const user = renderList()
    await screen.findByText('Asha')
    expect(screen.getByText(/registered/, { selector: 'p' })).toHaveTextContent('3 registered')

    await user.click(removeButton('Asha'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent("Remove Asha's registration?")
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))

    expect(hackathonsApi.removeRegistration).toHaveBeenCalledWith('h1', 'u1')
    await waitFor(() => expect(screen.queryByText('Asha')).not.toBeInTheDocument())
    expect(screen.getByText(/registered/, { selector: 'p' })).toHaveTextContent('2 registered')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does nothing when the admin cancels', async () => {
    const user = renderList()
    await screen.findByText('Asha')
    await user.click(removeButton('Asha'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(hackathonsApi.removeRegistration).not.toHaveBeenCalled()
    expect(screen.getByText('Asha')).toBeInTheDocument()
  })

  it('disables Remove with a hint when can_remove is false', async () => {
    renderList()
    await screen.findByText('Asha')
    expect(removeButton('Asha')).toBeEnabled()
    expect(removeButton('Ravi')).toBeDisabled()
    expect(removeButton('Meera')).toBeDisabled()
    expect(screen.getAllByText(IN_USE_HINT)).toHaveLength(2)
    expect(removeButton('Ravi').parentElement).toHaveAttribute('title', IN_USE_HINT)
  })

  it('follows can_remove, not the other flags', async () => {
    rows = [ROW({ id: 'h1_u4', user_id: 'u4', name: 'Kiran', has_team: true, can_remove: true })]
    renderList()
    await screen.findByText('Kiran')
    expect(removeButton('Kiran')).toBeEnabled()
    expect(screen.queryByText(IN_USE_HINT)).not.toBeInTheDocument()
  })

  it('shows the admin wording for REGISTRATION_IN_USE and keeps the row', async () => {
    hackathonsApi.removeRegistration.mockRejectedValue(
      apiError('REGISTRATION_IN_USE', "You can't cancel after joining a team or submitting."),
    )
    rows = [ASHA]
    const user = renderList()
    await screen.findByText('Asha')
    await user.click(removeButton('Asha'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText(IN_USE_HINT)).toBeInTheDocument()
    expect(screen.queryByText("You can't cancel after joining a team or submitting.")).not.toBeInTheDocument()
    expect(screen.getByText('Asha')).toBeInTheDocument()
  })
})

describe('Create and edit: Documents link', () => {
  it('saves the link on the draft with the basics', async () => {
    hackathonsApi.getDraft.mockResolvedValue({ ...DRAFT, current_step: 'basics', completed_steps: [] })
    const user = renderWizard()
    const input = await screen.findByLabelText(/Documents link/)
    expect(input).toHaveAttribute('placeholder', 'https://docs.google.com/...')
    expect(screen.getByText('Optional · Google Docs or Drive link')).toBeInTheDocument()

    await user.type(input, 'https://docs.google.com/document/d/abc')
    await saveAndContinue(user)
    await waitFor(() => expect(hackathonsApi.patchDraft).toHaveBeenCalledTimes(1))
    expect(hackathonsApi.patchDraft.mock.calls[0][1]).toMatchObject({
      hackathon_url: '',
      documents_url: 'https://docs.google.com/document/d/abc',
      current_step: 'guidelines',
    })
  })

  it('loads the saved link when a draft is reopened', async () => {
    hackathonsApi.getDraft.mockResolvedValue({
      ...DRAFT,
      current_step: 'basics',
      documents_url: 'https://drive.google.com/drive/folders/x',
    })
    renderWizard()
    expect(await screen.findByLabelText(/Documents link/)).toHaveValue('https://drive.google.com/drive/folders/x')
  })

  function renderEdit(onSubmit = vi.fn()) {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <HackathonForm
          initialValue={{ ...DRAFT, id: 'h1', documents_url: 'https://docs.google.com/old' }}
          onSubmit={onSubmit}
        />
      </MemoryRouter>,
    )
    return user
  }

  it('refuses a link that is not http(s) when editing', async () => {
    const user = renderEdit()
    const input = await screen.findByLabelText(/Documents link/)
    await user.clear(input)
    await user.type(input, 'docs.google.com/abc')
    await saveAndContinue(user)
    expect(
      await screen.findByText('Enter a complete URL beginning with http:// or https://'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { current: 'step' })).toHaveTextContent('Basics')
  })

  it('sends only the changed link when editing a hackathon', async () => {
    const onSubmit = vi.fn()
    const user = renderEdit(onSubmit)
    const input = await screen.findByLabelText(/Documents link/)
    expect(input).toHaveValue('https://docs.google.com/old')
    await user.clear(input)
    await user.type(input, 'https://docs.google.com/new')
    // Step through to the review step.
    for (let i = 0; i < 8 && !screen.queryByRole('button', { name: 'Save changes' }); i += 1) {
      await saveAndContinue(user)
    }
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalled())
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ documents_url: 'https://docs.google.com/new' })
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('hackathon_url')
  })
})
