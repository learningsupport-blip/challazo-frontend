import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ResourcesPage from '../ResourcesPage'
import { resourcesApi } from '../../../api/resources'
import { ApiError } from '../../../api/client'

// Every call the page makes is mocked: no test reaches a backend.
vi.mock('../../../api/resources', () => ({
  resourcesApi: {
    adminList: vi.fn(),
    topics: vi.fn(),
    progress: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn(),
  },
}))

const TOPICS = [
  { key: 'hackathon_fundamentals', name: 'Hackathon Fundamentals' },
  { key: 'problem_discovery', name: 'Problem Discovery' },
]

function resource(id, order, extra = {}) {
  return {
    id,
    title: `Video ${id}`,
    description: `About ${id}`,
    video_url: `https://youtu.be/dQw4w9WgXc${id}`,
    video_provider: 'youtube',
    video_id: `dQw4w9WgXc${id}`,
    topic: 'hackathon_fundamentals',
    is_hidden: false,
    order,
    created_by: 'u1',
    created_at: '2027-01-01T10:00:00+05:30',
    updated_at: '2027-01-01T10:00:00+05:30',
    ...extra,
  }
}

const cardTitles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const cardOf = (title) => screen.getByRole('heading', { name: title, level: 3 }).closest('[data-card]')

beforeEach(() => {
  vi.clearAllMocks()
  resourcesApi.adminList.mockResolvedValue([resource('B', 1), resource('A', 0)])
  resourcesApi.topics.mockResolvedValue(TOPICS)
  resourcesApi.progress.mockResolvedValue([
    { resource_id: 'A', title: 'Video A', topic: 'hackathon_fundamentals', opened_count: 5, completed_count: 2 },
  ])
  resourcesApi.reorder.mockResolvedValue({})
})

describe('Super Admin Resources page', () => {
  it('lists resources in their saved order with their progress counts', async () => {
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    expect(cardTitles()).toEqual(['Video A', 'Video B'])
    expect(cardOf('Video A')).toHaveTextContent('Opened 5 · Done 2')
    expect(cardOf('Video B')).toHaveTextContent('Opened 0 · Done 0')
    expect(within(cardOf('Video A')).getByText('Hackathon Fundamentals')).toBeInTheDocument()
  })

  it('shows an empty state when there are no resources', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    render(<ResourcesPage />)

    expect(await screen.findByText('No resources yet')).toBeInTheDocument()
  })

  it('shows a load error with Try again', async () => {
    resourcesApi.adminList.mockRejectedValueOnce(new Error('Server down'))
    render(<ResourcesPage />)

    expect(await screen.findByText('Unable to load resources')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Video A')).toBeInTheDocument()
  })

  it('refuses a wrong video link without calling the backend', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click((await screen.findAllByRole('button', { name: 'Add resource' }))[0])
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Title/), 'Pitching')
    await user.type(within(dialog).getByLabelText(/Video link/), 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')
    await user.selectOptions(within(dialog).getByLabelText(/Topic/), 'problem_discovery')
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    expect(within(dialog).getByText('Enter a YouTube or Google Drive video link.')).toBeInTheDocument()
    expect(resourcesApi.create).not.toHaveBeenCalled()
  })

  it('adds a resource with a topic from the fixed list', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create.mockResolvedValue(resource('C', 0, { title: 'Pitching', topic: 'problem_discovery' }))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click((await screen.findAllByRole('button', { name: 'Add resource' }))[0])
    const dialog = screen.getByRole('dialog')
    const topic = within(dialog).getByLabelText(/Topic/)
    await waitFor(() => expect(within(topic).getByRole('option', { name: 'Problem Discovery' })).toBeInTheDocument())
    await user.type(within(dialog).getByLabelText(/Title/), '  Pitching ')
    await user.type(within(dialog).getByLabelText(/Description/), 'How to pitch')
    await user.type(within(dialog).getByLabelText(/Video link/), 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view')
    await user.selectOptions(topic, 'problem_discovery')
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    expect(resourcesApi.create).toHaveBeenCalledWith({
      title: 'Pitching',
      description: 'How to pitch',
      video_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
      topic: 'problem_discovery',
    })
    expect(await screen.findByRole('heading', { name: 'Pitching', level: 3 })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the backend link error under the video link field', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create.mockRejectedValue(
      new ApiError('Enter a YouTube or Google Drive video link.', {
        status: 400,
        data: { detail: 'Enter a YouTube or Google Drive video link.' },
      }),
    )
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click((await screen.findAllByRole('button', { name: 'Add resource' }))[0])
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/Title/), 'Pitching')
    await user.type(within(dialog).getByLabelText(/Video link/), 'https://youtu.be/dQw4w9WgXcQ')
    await user.selectOptions(within(dialog).getByLabelText(/Topic/), 'problem_discovery')
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    const link = within(dialog).getByLabelText(/Video link/)
    await waitFor(() => expect(link).toHaveAttribute('aria-invalid', 'true'))
    expect(within(dialog).getByText('Enter a YouTube or Google Drive video link.')).toBeInTheDocument()
  })

  it('edits a resource', async () => {
    resourcesApi.update.mockImplementation(async (id, payload) => resource(id, 0, payload))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Edit Video A' }))
    const dialog = screen.getByRole('dialog')
    const title = within(dialog).getByLabelText(/Title/)
    expect(title).toHaveValue('Video A')
    await user.clear(title)
    await user.type(title, 'Intro')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(resourcesApi.update).toHaveBeenCalledWith('A', {
      title: 'Intro',
      description: 'About A',
      video_url: 'https://youtu.be/dQw4w9WgXcA',
      topic: 'hackathon_fundamentals',
    })
    expect(await screen.findByRole('heading', { name: 'Intro', level: 3 })).toBeInTheDocument()
  })

  it('deletes a resource after asking', async () => {
    resourcesApi.remove.mockResolvedValue(null)
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Delete Video A' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete resource' }))

    expect(resourcesApi.remove).toHaveBeenCalledWith('A')
    await waitFor(() => expect(screen.queryByText('Video A')).not.toBeInTheDocument())
  })

  it('moves a resource down and saves the whole new order', async () => {
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    expect(screen.getByRole('button', { name: 'Move Video A up' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))

    expect(resourcesApi.reorder).toHaveBeenCalledWith(['B', 'A'])
    expect(cardTitles()).toEqual(['Video B', 'Video A'])
  })

  it('puts the order back when saving it fails', async () => {
    resourcesApi.reorder.mockRejectedValue(new Error('Could not save'))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))

    expect(await screen.findByText('Could not save')).toBeInTheDocument()
    expect(cardTitles()).toEqual(['Video A', 'Video B'])
  })

  it('hides and shows a resource', async () => {
    resourcesApi.update.mockImplementation(async (id, payload) => resource(id, 0, payload))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    await user.click(within(cardOf('Video A')).getByRole('button', { name: 'Hide from students' }))

    expect(resourcesApi.update).toHaveBeenCalledWith('A', { is_hidden: true })
    expect(await within(cardOf('Video A')).findByText('Hidden')).toBeInTheDocument()
    expect(within(cardOf('Video A')).getByRole('button', { name: 'Show to students' })).toBeInTheDocument()
  })
})
