import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StudentResourcesPage from '../ResourcesPage'
import { resourcesApi } from '../../../api/resources'
import { ApiError } from '../../../api/client'

// Every call the page makes is mocked: no test reaches a backend.
vi.mock('../../../api/resources', () => ({
  resourcesApi: { list: vi.fn(), setProgress: vi.fn() },
}))

// GET /resources: no bucket path, only the short-lived play link.
const BASICS = {
  id: 'r1',
  title: 'What is a hackathon',
  description: 'The basics in five minutes',
  video_play_url: 'https://storage.example/resources/r1/video.mp4?signed',
  topic: 'hackathon_fundamentals',
  custom_topic: null,
  order: 1,
  status: 'not_started',
  opened_at: null,
  completed_at: null,
}

const TEAMS = {
  id: 'r2',
  title: 'Working as a team',
  description: '',
  video_play_url: 'https://storage.example/resources/r2/video.webm?signed',
  topic: 'other',
  custom_topic: 'Team building',
  order: 2,
  status: 'completed',
  opened_at: '2027-01-02T10:00:00+05:30',
  completed_at: '2027-01-02T10:05:00+05:30',
}

const cardOf = (title) => screen.getByRole('heading', { name: title, level: 3 }).closest('[data-card]')

async function openPlayer(user, title) {
  await user.click(await screen.findByRole('button', { name: `Watch ${title}` }))
  return within(screen.getByRole('dialog', { name: title })).getByTitle(title)
}

beforeEach(() => {
  vi.clearAllMocks()
  resourcesApi.list.mockResolvedValue([TEAMS, BASICS])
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
    expect(titles).toEqual(['What is a hackathon', 'Working as a team'])

    const first = cardOf('What is a hackathon')
    expect(first).toHaveTextContent('The basics in five minutes')
    expect(first).toHaveTextContent('Hackathon Fundamentals')
    expect(within(first).getByRole('button', { name: 'Watch What is a hackathon' })).toBeEnabled()
  })

  it('shows the custom topic text for an "Other" video', async () => {
    render(<StudentResourcesPage />)

    const card = await waitFor(() => cardOf('Working as a team'))
    expect(within(card).getByText('Team building')).toBeInTheDocument()
    expect(within(card).queryByText('Other')).not.toBeInTheDocument()
  })

  it('plays the uploaded video with the normal video player', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    const video = await openPlayer(user, 'What is a hackathon')
    expect(video.tagName).toBe('VIDEO')
    expect(video).toHaveAttribute('src', BASICS.video_play_url)
    expect(video).toHaveAttribute('controls')
    // Opening the popup alone is not "opened": pressing play is.
    expect(resourcesApi.setProgress).not.toHaveBeenCalled()
  })

  it('sends "opened" once, the first time play is pressed', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    const video = await openPlayer(user, 'What is a hackathon')
    fireEvent.play(video)
    fireEvent.pause(video)
    fireEvent.play(video)

    await waitFor(() => expect(resourcesApi.setProgress).toHaveBeenCalledTimes(1))
    expect(resourcesApi.setProgress).toHaveBeenCalledWith('r1', 'opened')

    // Closing and watching again does not send it again.
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    fireEvent.play(await openPlayer(user, 'What is a hackathon'))
    expect(resourcesApi.setProgress).toHaveBeenCalledTimes(1)
  })

  it('does not send "opened" for a video already done', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    fireEvent.play(await openPlayer(user, 'Working as a team'))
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

    const card = await waitFor(() => cardOf('Working as a team'))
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
    resourcesApi.list.mockResolvedValueOnce([TEAMS, BASICS]).mockResolvedValue([TEAMS])
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    await user.click(await screen.findByRole('button', { name: 'Mark What is a hackathon as done' }))

    expect(await screen.findByText('This video is no longer available.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('What is a hackathon')).not.toBeInTheDocument())
    expect(screen.getByText('1 of 1 done')).toBeInTheDocument()
  })

  it('turns Watch off for a video without a play link', async () => {
    resourcesApi.list.mockResolvedValue([{ ...BASICS, video_play_url: null }])
    render(<StudentResourcesPage />)

    expect(await screen.findByText("This video isn't available right now.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Watch What is a hackathon' })).toBeDisabled()
  })

  it('offers fresh play links when the video fails to load', async () => {
    const user = userEvent.setup()
    render(<StudentResourcesPage />)

    fireEvent.error(await openPlayer(user, 'What is a hackathon'))

    expect(await screen.findByText('This video could not be played')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reload videos' }))
    await waitFor(() => expect(resourcesApi.list).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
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
