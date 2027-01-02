import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StudentResourcesPage from '../ResourcesPage'
import { resourcesApi } from '../../../api/resources'
import { ApiError } from '../../../api/client'

// Every call the page makes is mocked: no test reaches a backend.
vi.mock('../../../api/resources', () => ({
  resourcesApi: { list: vi.fn(), setProgress: vi.fn() },
}))

const YOUTUBE = {
  id: 'r1',
  title: 'What is a hackathon',
  description: 'The basics in five minutes',
  video_url: 'https://youtu.be/dQw4w9WgXcQ',
  video_provider: 'youtube',
  video_id: 'dQw4w9WgXcQ',
  topic: 'hackathon_fundamentals',
  order: 1,
  status: 'not_started',
  opened_at: null,
  completed_at: null,
}

const DRIVE = {
  id: 'r2',
  title: 'Pitch like a pro',
  description: '',
  video_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view',
  video_provider: 'drive',
  video_id: '1AbCdEfGhIjKlMn',
  topic: 'pitching_storytelling',
  order: 2,
  status: 'completed',
  opened_at: '2027-01-02T10:00:00+05:30',
  completed_at: '2027-01-02T10:05:00+05:30',
}

const cardOf = (title) => screen.getByRole('heading', { name: title, level: 3 }).closest('[data-card]')

beforeEach(() => {
  vi.clearAllMocks()
  resourcesApi.list.mockResolvedValue([DRIVE, YOUTUBE])
  // POST /resources/{id}/progress answers { resource_id, status, opened_at, completed_at }.
  resourcesApi.setProgress.mockImplementation(async (id, status) => ({
    resource_id: id,
    status,
    opened_at: '2027-01-02T12:00:00+05:30',
    completed_at: status === 'completed' ? '2027-01-02T12:00:00+05:30' : null,
  }))
})

describe('Student Resources page', () => {
  it('shows each video as a card, in order, with "X of N done"', async () => {
    render(<StudentResourcesPage />)

    expect(await screen.findByText('1 of 2 done')).toBeInTheDocument()
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(titles).toEqual(['What is a hackathon', 'Pitch like a pro'])

    const first = cardOf('What is a hackathon')
    expect(first).toHaveTextContent('The basics in five minutes')
    expect(first).toHaveTextContent('Hackathon Fundamentals')
    expect(within(first).getByRole('button', { name: 'Watch What is a hackathon' })).toBeEnabled()
    expect(cardOf('Pitch like a pro')).toHaveTextContent('Pitching & Storytelling')
  })

  it('plays a YouTube video in the popup and saves "opened"', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Watch What is a hackathon' }))

    const dialog = screen.getByRole('dialog', { name: 'What is a hackathon' })
    expect(within(dialog).getByTitle('What is a hackathon')).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    )
    const fallback = within(dialog).getByRole('link', { name: 'Open it in a new tab' })
    expect(fallback).toHaveAttribute('href', YOUTUBE.video_url)
    expect(fallback).toHaveAttribute('target', '_blank')
    expect(resourcesApi.setProgress).toHaveBeenCalledWith('r1', 'opened')
  })

  it('plays a Drive video in the same popup with its preview page', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Watch Pitch like a pro' }))

    const dialog = screen.getByRole('dialog', { name: 'Pitch like a pro' })
    expect(within(dialog).getByTitle('Pitch like a pro')).toHaveAttribute(
      'src',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/preview',
    )
    // Already done: watching again does not send "opened".
    expect(resourcesApi.setProgress).not.toHaveBeenCalled()
  })

  it('marks a video as done and shows the Done tick', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    const card = await waitFor(() => cardOf('What is a hackathon'))
    await user.click(within(card).getByRole('button', { name: 'Mark What is a hackathon as done' }))

    expect(resourcesApi.setProgress).toHaveBeenCalledWith('r1', 'completed')
    expect(await within(card).findByText('Done')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: /as done/ })).not.toBeInTheDocument()
    expect(screen.getByText('2 of 2 done')).toBeInTheDocument()
  })

  it('shows a done video with its tick and no Mark as done button', async () => {
    render(<StudentResourcesPage />)

    const card = await waitFor(() => cardOf('Pitch like a pro'))
    expect(within(card).getByText('Done')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: /as done/ })).not.toBeInTheDocument()
  })

  it('says so when saving "done" fails', async () => {
    resourcesApi.setProgress.mockRejectedValue(new Error('Network down'))
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Mark What is a hackathon as done' }))

    expect(await screen.findByText('Network down')).toBeInTheDocument()
    expect(screen.getByText('1 of 2 done')).toBeInTheDocument()
  })

  it('reloads the list when a video was hidden or deleted meanwhile', async () => {
    resourcesApi.setProgress.mockRejectedValue(
      new ApiError('Resource not found', { status: 404, data: { detail: 'Resource not found' } }),
    )
    // First load, then the reload without the removed video.
    resourcesApi.list.mockResolvedValueOnce([DRIVE, YOUTUBE]).mockResolvedValue([DRIVE])
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Mark What is a hackathon as done' }))

    expect(await screen.findByText('This video is no longer available.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('What is a hackathon')).not.toBeInTheDocument())
    expect(screen.getByText('1 of 1 done')).toBeInTheDocument()
  })

  it('turns Watch off for a video link that cannot play', async () => {
    resourcesApi.list.mockResolvedValue([{ ...YOUTUBE, video_provider: 'vimeo' }])
    render(<StudentResourcesPage />)

    expect(await screen.findByText("This video link isn't working right now.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Watch What is a hackathon' })).toBeDisabled()
  })

  it('shows an empty state when there are no resources', async () => {
    resourcesApi.list.mockResolvedValue([])
    render(<StudentResourcesPage />)

    expect(await screen.findByText('No resources yet')).toBeInTheDocument()
    expect(screen.queryByText(/done$/)).not.toBeInTheDocument()
  })

  it('shows a load error with Try again', async () => {
    resourcesApi.list.mockRejectedValueOnce(new Error('Server down'))
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    expect(await screen.findByText('Unable to load resources')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('1 of 2 done')).toBeInTheDocument()
  })
})
