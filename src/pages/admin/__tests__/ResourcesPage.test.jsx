import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ResourcesPage from '../ResourcesPage'
import { resourcesApi } from '../../../api/resources'
import { ApiError } from '../../../api/client'
import { uploadVideoToStorage } from '../../../utils/videoUpload'

// Every call the page makes is mocked: no test reaches a backend or storage.
vi.mock('../../../api/resources', () => ({
  resourcesApi: {
    adminList: vi.fn(),
    topics: vi.fn(),
    progress: vi.fn(),
    uploadUrl: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn(),
  },
}))
vi.mock('../../../utils/videoUpload', () => ({ uploadVideoToStorage: vi.fn() }))

// GET /admin/resources/topics: the 9 fixed topics and "other", here shortened.
const TOPICS = [
  { key: 'hackathon_fundamentals', name: 'Hackathon Fundamentals' },
  { key: 'problem_discovery', name: 'Problem Discovery' },
  { key: 'other', name: 'Other' },
]

function resource(id, order, extra = {}) {
  return {
    id,
    title: `Video ${id}`,
    description: `About ${id}`,
    video_path: `gs://bucket/resources/${id}/video.mp4`,
    video_play_url: `https://storage.example/resources/${id}/video.mp4?signed`,
    topic: 'hackathon_fundamentals',
    custom_topic: null,
    is_hidden: false,
    order,
    created_by: 'u1',
    updated_by: 'u1',
    created_at: '2027-01-01T10:00:00+05:30',
    updated_at: '2027-01-01T10:00:00+05:30',
    ...extra,
  }
}

// The backend numbers order from 1, and sends the list in any order here.
const LIST = [resource('C', 3), resource('A', 1), resource('B', 2)]

// GET /admin/resources/progress: one row for every resource, hidden ones too.
const progressRow = (id, opened, completed) => ({
  resource_id: id,
  title: `Video ${id}`,
  topic: 'hackathon_fundamentals',
  custom_topic: null,
  is_hidden: false,
  opened_count: opened,
  completed_count: completed,
})

// PUT /admin/resources/order answers with every resource, renumbered from 1.
const savedOrder = async (ids) =>
  ids.map((id, index) => ({ ...LIST.find((item) => item.id === id), order: index + 1 }))

// POST /admin/resources/upload-url
const PLAN = {
  upload_url: 'https://storage.example/upload?signed',
  video_path: 'gs://bucket/resources/new1/video.mp4',
  object_name: 'resources/new1/video.mp4',
  content_type: 'video/mp4',
  required_headers: { 'Content-Type': 'video/mp4' },
  expires_in_seconds: 3600,
  max_upload_bytes: 524288000,
}

const mp4 = (name = 'pitch.mp4') => new File(['video bytes'], name, { type: 'video/mp4' })

const cardTitles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const cardOf = (title) => screen.getByRole('heading', { name: title, level: 3 }).closest('[data-card]')

async function openAddForm(user) {
  await user.click((await screen.findAllByRole('button', { name: 'Add resource' }))[0])
  const dialog = screen.getByRole('dialog')
  await waitFor(() =>
    expect(within(dialog).getByRole('option', { name: 'Problem Discovery' })).toBeInTheDocument(),
  )
  return dialog
}

async function fillAddForm(user, dialog, { file = mp4(), topic = 'problem_discovery' } = {}) {
  await user.type(within(dialog).getByLabelText(/Title/), '  Pitching ')
  await user.type(within(dialog).getByLabelText(/Description/), 'How to pitch')
  if (file) await user.upload(within(dialog).getByLabelText(/^Video/), file)
  await user.selectOptions(within(dialog).getByLabelText(/^Topic/), topic)
}

beforeEach(() => {
  vi.clearAllMocks()
  resourcesApi.adminList.mockResolvedValue(LIST)
  resourcesApi.topics.mockResolvedValue(TOPICS)
  resourcesApi.progress.mockResolvedValue([
    progressRow('A', 5, 2),
    progressRow('B', 0, 0),
    progressRow('C', 1, 0),
  ])
  resourcesApi.reorder.mockImplementation(savedOrder)
  resourcesApi.uploadUrl.mockResolvedValue(PLAN)
  uploadVideoToStorage.mockImplementation(async (_file, _plan, { onProgress }) => onProgress(100))
})

describe('Super Admin Resources page', () => {
  it('lists resources in their saved order with their progress counts', async () => {
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    expect(cardTitles()).toEqual(['Video A', 'Video B', 'Video C'])
    expect(cardOf('Video A')).toHaveTextContent('Opened 5 · Done 2')
    expect(cardOf('Video B')).toHaveTextContent('Opened 0 · Done 0')
    expect(cardOf('Video C')).toHaveTextContent('Opened 1 · Done 0')
    expect(within(cardOf('Video A')).getByText('Hackathon Fundamentals')).toBeInTheDocument()
  })

  it('shows the custom topic text on an "Other" card', async () => {
    resourcesApi.adminList.mockResolvedValue([
      resource('A', 1, { topic: 'other', custom_topic: 'Team building' }),
    ])
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    expect(within(cardOf('Video A')).getByText('Team building')).toBeInTheDocument()
    expect(within(cardOf('Video A')).queryByText('Other')).not.toBeInTheDocument()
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

  it('previews a video with the normal video player', async () => {
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Preview Video A' }))

    const dialog = screen.getByRole('dialog', { name: 'Video A' })
    const video = within(dialog).getByTitle('Video A')
    expect(video.tagName).toBe('VIDEO')
    expect(video).toHaveAttribute('src', LIST[1].video_play_url)
    expect(video).toHaveAttribute('controls')
  })

  it('uploads the video, then adds the resource with its video_path', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create.mockResolvedValue(resource('N', 1, { title: 'Pitching', topic: 'problem_discovery' }))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    const file = mp4()
    await fillAddForm(user, dialog, { file })
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    await screen.findByRole('heading', { name: 'Pitching', level: 3 })
    expect(resourcesApi.uploadUrl).toHaveBeenCalledWith(file, expect.anything())
    expect(uploadVideoToStorage).toHaveBeenCalledWith(file, PLAN, expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(resourcesApi.create).toHaveBeenCalledWith({
      title: 'Pitching',
      description: 'How to pitch',
      topic: 'problem_discovery',
      custom_topic: null,
      video_path: PLAN.video_path,
    })
    expect(resourcesApi.uploadUrl.mock.invocationCallOrder[0]).toBeLessThan(
      resourcesApi.create.mock.invocationCallOrder[0],
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows a progress bar while the video uploads', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create.mockResolvedValue(resource('N', 1, { title: 'Pitching' }))
    let finish
    uploadVideoToStorage.mockImplementation(
      (_file, _plan, { onProgress }) =>
        new Promise((resolve) => {
          onProgress(40)
          finish = resolve
        }),
    )
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    await fillAddForm(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    const bar = await within(dialog).findByRole('progressbar', { name: 'Video upload' })
    expect(bar).toHaveAttribute('aria-valuenow', '40')
    expect(within(dialog).getByRole('button', { name: 'Uploading… 40%' })).toBeDisabled()
    expect(resourcesApi.create).not.toHaveBeenCalled()

    finish()
    await waitFor(() => expect(resourcesApi.create).toHaveBeenCalled())
  })

  it('needs a video when adding', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    await fillAddForm(user, dialog, { file: null })
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    expect(within(dialog).getByText('Choose a video to upload.')).toBeInTheDocument()
    expect(resourcesApi.uploadUrl).not.toHaveBeenCalled()
    expect(resourcesApi.create).not.toHaveBeenCalled()
  })

  it('refuses a file that is not a video without calling the backend', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    const user = userEvent.setup({ applyAccept: false })
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    await fillAddForm(user, dialog, { file: new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' }) })

    expect(within(dialog).getByText('Choose a video file: MP4, MOV, WebM, MKV, MPEG, OGV or AVI.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))
    expect(resourcesApi.uploadUrl).not.toHaveBeenCalled()
  })

  it('refuses a video over the size limit with the student upload message', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    const big = mp4('long.mp4')
    Object.defineProperty(big, 'size', { value: 600 * 1024 * 1024 })
    await fillAddForm(user, dialog, { file: big })

    expect(within(dialog).getByText(/^Choose a video smaller than 500/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Video/)).toHaveAttribute('accept', expect.stringContaining('video/mp4'))
  })

  it('shows the backend upload error under the video field', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.uploadUrl.mockRejectedValue(
      new ApiError('Video is too large (600.0 MiB; max 500 MiB).', {
        status: 413,
        data: { detail: 'Video is too large (600.0 MiB; max 500 MiB).' },
      }),
    )
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    await fillAddForm(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    expect(await within(dialog).findByText('Video is too large (600.0 MiB; max 500 MiB).')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Video/)).toHaveAttribute('aria-invalid', 'true')
    expect(resourcesApi.create).not.toHaveBeenCalled()
  })

  it('does not upload the same file again when saving fails', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create
      .mockRejectedValueOnce(new Error('Server busy'))
      .mockResolvedValueOnce(resource('N', 1, { title: 'Pitching' }))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    await fillAddForm(user, dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))
    expect(await within(dialog).findByText('Server busy')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))
    await screen.findByRole('heading', { name: 'Pitching', level: 3 })
    expect(resourcesApi.uploadUrl).toHaveBeenCalledTimes(1)
    expect(resourcesApi.create).toHaveBeenLastCalledWith(expect.objectContaining({ video_path: PLAN.video_path }))
  })

  it('asks for a custom topic when the topic is Other', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create.mockImplementation(async (payload) => resource('N', 1, payload))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    expect(within(dialog).queryByLabelText(/Custom topic/)).not.toBeInTheDocument()
    await fillAddForm(user, dialog, { topic: 'other' })
    const custom = within(dialog).getByLabelText(/Custom topic/)
    expect(custom).toHaveAttribute('maxLength', '60')

    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))
    expect(within(dialog).getByText('Enter a custom topic.')).toBeInTheDocument()
    expect(resourcesApi.uploadUrl).not.toHaveBeenCalled()

    await user.type(custom, ' Team building ')
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    await waitFor(() =>
      expect(resourcesApi.create).toHaveBeenCalledWith(
        expect.objectContaining({ topic: 'other', custom_topic: 'Team building' }),
      ),
    )
    expect(await within(cardOf('Pitching')).findByText('Team building')).toBeInTheDocument()
  })

  it('shows the backend custom topic error under its field', async () => {
    resourcesApi.adminList.mockResolvedValue([])
    resourcesApi.create.mockRejectedValue(
      new ApiError('Enter a custom topic when the topic is Other.', {
        status: 400,
        data: { detail: 'Enter a custom topic when the topic is Other.' },
      }),
    )
    const user = userEvent.setup()
    render(<ResourcesPage />)

    const dialog = await openAddForm(user)
    await fillAddForm(user, dialog, { topic: 'other' })
    await user.type(within(dialog).getByLabelText(/Custom topic/), 'x')
    await user.click(within(dialog).getByRole('button', { name: 'Add resource' }))

    expect(await within(dialog).findByText('Enter a custom topic when the topic is Other.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/Custom topic/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('edits a resource and keeps the old video when no new one is picked', async () => {
    resourcesApi.update.mockImplementation(async (id, payload) => resource(id, 1, payload))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Edit Video A' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(/Leave empty to keep the current video/)).toBeInTheDocument()
    const title = within(dialog).getByLabelText(/Title/)
    expect(title).toHaveValue('Video A')
    await user.clear(title)
    await user.type(title, 'Intro')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('heading', { name: 'Intro', level: 3 })).toBeInTheDocument()
    expect(resourcesApi.update).toHaveBeenCalledWith('A', {
      title: 'Intro',
      description: 'About A',
      topic: 'hackathon_fundamentals',
      custom_topic: null,
    })
    expect(resourcesApi.uploadUrl).not.toHaveBeenCalled()
  })

  it('edits a resource with a new video', async () => {
    resourcesApi.update.mockImplementation(async (id, payload) => resource(id, 1, payload))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Edit Video A' }))
    const dialog = screen.getByRole('dialog')
    await user.upload(within(dialog).getByLabelText(/Replace video/), mp4('new.mp4'))
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(resourcesApi.update).toHaveBeenCalledWith('A', expect.objectContaining({ video_path: PLAN.video_path })),
    )
  })

  it('deletes a resource after asking', async () => {
    resourcesApi.remove.mockResolvedValue({ message: 'Resource deleted successfully' })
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
    expect(screen.getByRole('button', { name: 'Move Video C down' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))

    // Every resource exactly once, in the new order.
    expect(resourcesApi.reorder).toHaveBeenLastCalledWith(['B', 'A', 'C'])
    await waitFor(() => expect(cardTitles()).toEqual(['Video B', 'Video A', 'Video C']))

    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))
    expect(resourcesApi.reorder).toHaveBeenLastCalledWith(['B', 'C', 'A'])
    await waitFor(() => expect(cardTitles()).toEqual(['Video B', 'Video C', 'Video A']))
  })

  it('shows the order the backend saved', async () => {
    resourcesApi.reorder.mockImplementation(() => savedOrder(['C', 'B', 'A']))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))

    await waitFor(() => expect(cardTitles()).toEqual(['Video C', 'Video B', 'Video A']))
  })

  it('puts the order back when saving it fails', async () => {
    resourcesApi.reorder.mockRejectedValue(new Error('Could not save'))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))

    expect(await screen.findByText('Could not save')).toBeInTheDocument()
    expect(cardTitles()).toEqual(['Video A', 'Video B', 'Video C'])
  })

  it('reloads the list when the backend says it changed', async () => {
    resourcesApi.reorder.mockRejectedValue(
      new ApiError('Send every resource id exactly once.', {
        status: 400,
        data: { detail: 'Send every resource id exactly once.' },
      }),
    )
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    resourcesApi.adminList.mockResolvedValue([...LIST, resource('D', 4)])
    await user.click(screen.getByRole('button', { name: 'Move Video A down' }))

    expect(
      await screen.findByText('The list changed since you opened it. It has been reloaded, so try again.'),
    ).toBeInTheDocument()
    expect(await screen.findByText('Video D')).toBeInTheDocument()
    expect(resourcesApi.adminList).toHaveBeenCalledTimes(2)
  })

  it('hides and shows a resource', async () => {
    resourcesApi.update.mockImplementation(async (id, payload) => resource(id, 1, payload))
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await screen.findByText('Video A')
    await user.click(within(cardOf('Video A')).getByRole('button', { name: 'Hide from students' }))

    expect(resourcesApi.update).toHaveBeenCalledWith('A', { is_hidden: true })
    expect(await within(cardOf('Video A')).findByText('Hidden')).toBeInTheDocument()
    expect(within(cardOf('Video A')).getByRole('button', { name: 'Show to students' })).toBeInTheDocument()
  })

  it('offers fresh play links when a preview fails', async () => {
    const user = userEvent.setup()
    render(<ResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Preview Video A' }))
    fireEvent.error(within(screen.getByRole('dialog')).getByTitle('Video A'))

    expect(await screen.findByText('This video could not be played')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reload videos' }))
    await waitFor(() => expect(resourcesApi.adminList).toHaveBeenCalledTimes(2))
  })
})
