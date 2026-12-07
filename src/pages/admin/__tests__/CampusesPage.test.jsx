import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import CampusesPage from '../CampusesPage'
import { batchesApi, universitiesApi } from '../../../api/universities'
import { navFor } from '../../../components/layout/navItems'
import { clearQueryCache } from '../../../lib/queryCache'
import { PERMISSIONS } from '../../../utils/access'

// The API is mocked: no test reaches a backend.
vi.mock('../../../api/universities', () => ({
  universitiesApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  batchesApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
}))
vi.mock('../../../api/client', () => ({ api: {}, setCsrfToken: vi.fn() }))

const auth = { user: null }
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => auth }))

const ADMIN = { role: 'admin' }
const customRole = (...permissions) => ({ role: 'custom', permissions })

const UNIVERSITIES = [
  { id: 'u-hyd', name: 'NIAT', location: 'Hyderabad', display_label: 'NIAT, Hyderabad' },
  { id: 'u-chn', name: 'NIAT', location: 'Chennai', display_label: 'NIAT, Chennai' },
]
const BATCHES = {
  'u-hyd': [{ id: 'b-1', university_id: 'u-hyd', name: '2024-2028', total_students: 60 }],
  'u-chn': [{ id: 'b-2', university_id: 'u-chn', name: '2025-2029', total_students: 45 }],
}

function renderPage(user, url = '/admin/niat-campuses') {
  auth.user = user
  const events = userEvent.setup()
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/admin/niat-campuses" element={<CampusesPage />} />
      </Routes>
    </MemoryRouter>,
  )
  return events
}

const dialog = () => screen.getByRole('dialog')

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  universitiesApi.list.mockResolvedValue(UNIVERSITIES)
  universitiesApi.create.mockResolvedValue({ id: 'u-new' })
  universitiesApi.update.mockResolvedValue({ id: 'u-hyd' })
  batchesApi.list.mockImplementation(async (id) => BATCHES[id] || [])
  batchesApi.create.mockResolvedValue({ id: 'b-new' })
  batchesApi.update.mockResolvedValue({ id: 'b-1' })
})

describe('NIAT Campus Management: Universities', () => {
  it('lists name and location, without college type or student count', async () => {
    renderPage(ADMIN)
    expect(await screen.findByText('Hyderabad')).toBeInTheDocument()
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(['Name', 'Location', ''])
  })

  it('has only name and location in the form and sends only those', async () => {
    const user = renderPage(ADMIN)
    await screen.findByText('Hyderabad')
    await user.click(screen.getAllByRole('button', { name: 'Add university' })[0])

    const form = dialog()
    const fields = within(form).getAllByRole('textbox')
    expect(fields).toHaveLength(2)
    expect(within(form).getByLabelText(/^University name/)).toBeInTheDocument()
    expect(within(form).getByLabelText(/^Location/)).toBeInTheDocument()
    expect(within(form).queryByLabelText(/College type/)).not.toBeInTheDocument()
    expect(within(form).queryByLabelText(/students/i)).not.toBeInTheDocument()
    expect(within(form).queryByRole('combobox')).not.toBeInTheDocument()
    expect(within(form).queryByRole('spinbutton')).not.toBeInTheDocument()

    await user.type(within(form).getByLabelText(/^University name/), ' NIAT ')
    await user.type(within(form).getByLabelText(/^Location/), 'Pune')
    await user.click(within(form).getByRole('button', { name: 'Add university' }))

    await waitFor(() =>
      expect(universitiesApi.create).toHaveBeenCalledWith({ name: 'NIAT', location: 'Pune' }),
    )
  })

  it('searches universities by name or location', async () => {
    const user = renderPage(ADMIN)
    await screen.findByText('Hyderabad')
    const search = screen.getByRole('searchbox', { name: 'Search universities' })

    await user.type(search, 'chen')
    expect(screen.getByText('Chennai')).toBeInTheDocument()
    expect(screen.queryByText('Hyderabad')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'pune')
    expect(screen.getByText('No matching universities')).toBeInTheDocument()

    await user.clear(search)
    expect(screen.getByText('Hyderabad')).toBeInTheDocument()
    expect(screen.getByText('Chennai')).toBeInTheDocument()
  })

  it('edits with only name and location', async () => {
    const user = renderPage(ADMIN)
    await screen.findByText('Hyderabad')
    await user.click(screen.getAllByRole('button', { name: 'Edit NIAT' })[0])
    const location = within(dialog()).getByLabelText(/^Location/)
    expect(location).toHaveValue('Hyderabad')
    await user.clear(location)
    await user.type(location, 'Secunderabad')
    await user.click(within(dialog()).getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(universitiesApi.update).toHaveBeenCalledWith('u-hyd', {
        name: 'NIAT',
        location: 'Secunderabad',
      }),
    )
  })
})

describe('NIAT Campus Management: Batches', () => {
  it('lists every university’s batches with university, batch and number of students', async () => {
    renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row').slice(1).map((row) =>
      within(row).getAllByRole('cell').slice(0, 3).map((cell) => cell.textContent),
    )
    expect(rows).toEqual([
      ['NIAT, Hyderabad', '2024-2028', '60'],
      ['NIAT, Chennai', '2025-2029', '45'],
    ])
  })

  it('searches batches by batch name and by university', async () => {
    const user = renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    await screen.findByText('2025-2029')
    const search = screen.getByRole('combobox', { name: 'Search batches' })

    await user.type(search, 'chennai')
    expect(screen.getByText('2025-2029')).toBeInTheDocument()
    expect(screen.queryByText('2024-2028')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, '2024')
    expect(screen.getByText('2024-2028')).toBeInTheDocument()
    expect(screen.queryByText('2025-2029')).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'mumbai')
    expect(screen.getByText('No matching batches')).toBeInTheDocument()
  })

  it('picks a university from the one search bar, then searches within it', async () => {
    batchesApi.list.mockImplementation(async (id) =>
      id === 'u-hyd'
        ? [
            ...BATCHES['u-hyd'],
            { id: 'b-3', university_id: 'u-hyd', name: '2025-2029', total_students: 30 },
          ]
        : BATCHES[id] || [],
    )
    const user = renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    await screen.findByText('2024-2028')
    const tableRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)

    // One bar only: no separate university dropdown.
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    const bar = screen.getByRole('combobox', { name: 'Search batches' })

    // Typing offers the matching universities under the bar.
    await user.type(bar, 'hyd')
    const list = screen.getByRole('listbox', { name: 'University' })
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'NIAT, HyderabadUniversity',
    ])

    // Picking one puts it in the bar as a chip and clears the text.
    await user.click(within(list).getByRole('option'))
    expect(bar).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Remove university NIAT, Hyderabad' })).toBeInTheDocument()
    expect(tableRows()).toHaveLength(2)
    expect(within(screen.getByRole('table')).queryByText('NIAT, Chennai')).not.toBeInTheDocument()

    // The text now searches within that university.
    await user.type(bar, '2025')
    expect(tableRows()).toHaveLength(1)
    expect(tableRows()[0]).toHaveTextContent('NIAT, Hyderabad')
    expect(tableRows()[0]).toHaveTextContent('2025-2029')

    // Removing the chip goes back to every university.
    await user.click(screen.getByRole('button', { name: 'Remove university NIAT, Hyderabad' }))
    expect(tableRows()).toHaveLength(2)
    expect(within(screen.getByRole('table')).getByText('NIAT, Chennai')).toBeInTheDocument()
  })

  it('picks a university with the keyboard and removes it with Backspace', async () => {
    const user = renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    await screen.findByText('2024-2028')
    const bar = screen.getByRole('combobox', { name: 'Search batches' })

    await user.type(bar, 'niat')
    expect(bar).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{ArrowDown}{Enter}')
    expect(
      screen.getByRole('button', { name: 'Remove university NIAT, Chennai' }),
    ).toBeInTheDocument()
    expect(bar).toHaveAttribute('aria-expanded', 'false')

    await user.keyboard('{Backspace}')
    expect(screen.queryByRole('button', { name: /^Remove university/ })).not.toBeInTheDocument()
  })

  it('sends the selected university, batch name and number of students', async () => {
    const user = renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    await screen.findByText('2024-2028')
    await user.click(screen.getByRole('button', { name: 'Add batch' }))

    const form = dialog()
    await user.selectOptions(within(form).getByLabelText(/^Select university/), 'u-chn')
    await user.type(within(form).getByLabelText(/^Batch name/), '2026-2030')
    await user.type(within(form).getByLabelText(/^Number of students/), '72')
    await user.click(within(form).getByRole('button', { name: 'Add batch' }))

    await waitFor(() =>
      expect(batchesApi.create).toHaveBeenCalledWith('u-chn', {
        name: '2026-2030',
        total_students: 72,
      }),
    )
  })

  it('asks for a university before saving a batch', async () => {
    const user = renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    await screen.findByText('2024-2028')
    await user.click(screen.getByRole('button', { name: 'Add batch' }))
    await user.type(within(dialog()).getByLabelText(/^Batch name/), '2026-2030')
    await user.type(within(dialog()).getByLabelText(/^Number of students/), '72')
    await user.click(within(dialog()).getByRole('button', { name: 'Add batch' }))

    expect(within(dialog()).getByText('Select a university.')).toBeInTheDocument()
    expect(batchesApi.create).not.toHaveBeenCalled()
  })

  it('edits a batch on its own university, which cannot be changed', async () => {
    const user = renderPage(ADMIN, '/admin/niat-campuses?tab=batches')
    await screen.findByText('2025-2029')
    await user.click(screen.getByRole('button', { name: 'Edit 2025-2029' }))

    const form = dialog()
    expect(within(form).getByLabelText(/^Select university/)).toBeDisabled()
    expect(within(form).getByLabelText(/^Select university/)).toHaveValue('u-chn')
    const count = within(form).getByLabelText(/^Number of students/)
    await user.clear(count)
    await user.type(count, '50')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(batchesApi.update).toHaveBeenCalledWith('u-chn', 'b-2', {
        name: '2025-2029',
        total_students: 50,
      }),
    )
  })
})

describe('NIAT Campus Management: access', () => {
  it('shows both tabs for Admin', async () => {
    renderPage(ADMIN)
    expect(screen.getByRole('tab', { name: 'Universities' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Batches' })).toBeInTheDocument()
    await screen.findByText('Hyderabad')
  })

  it('shows only the Batches section to a role with only batch management', async () => {
    renderPage(customRole(PERMISSIONS.BATCH_MANAGEMENT))
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Batches' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Universities' })).not.toBeInTheDocument()
    await screen.findByText('2024-2028')
  })

  it('has one sidebar item that either permission shows', () => {
    const items = (user) =>
      navFor(user)
        .flatMap((item) => item.children || [item])
        .map((item) => item.label)
    for (const user of [
      ADMIN,
      customRole(PERMISSIONS.UNIVERSITY_MANAGEMENT),
      customRole(PERMISSIONS.BATCH_MANAGEMENT),
    ]) {
      expect(items(user)).toContain('NIAT Campus Management')
      expect(items(user)).not.toContain('University Management')
      expect(items(user)).not.toContain('Batch Management')
    }
    expect(items(customRole(PERMISSIONS.STUDENT_MANAGEMENT))).not.toContain(
      'NIAT Campus Management',
    )
  })
})
