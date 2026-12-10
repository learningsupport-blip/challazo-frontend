import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import NewEvaluationPage from '../NewEvaluationPage'
import { hackathonsApi } from '../../../api/hackathons'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module is mocked: no test reaches a backend.
vi.mock('../../../api/client', () => ({ api: {}, request: vi.fn(), download: vi.fn(), setCsrfToken: vi.fn() }))
vi.mock('../../../api/hackathons', () => ({ hackathonsApi: { list: vi.fn() } }))
vi.mock('../../../api/evaluation', () => ({
  evaluationApi: { getAcceptedVideoTypes: vi.fn().mockResolvedValue({ types: [], max_size_mb: 500 }) },
}))
vi.mock('../../../lib/logrocket', () => ({ trackEvent: vi.fn(), captureError: vi.fn() }))
vi.mock('../../../components/evaluation/ScreenRecorder', () => ({ default: () => null }))
// The enrollment gate has its own tests; here it only shows which hackathon it got.
vi.mock('../../../components/hackathons/ParticipationPanel', () => ({
  default: ({ hackathonId }) => <p>Participation for {hackathonId}</p>,
}))

const round = { title: 'Round 1', published: true, round_status: 'open', evaluation_requirement: { id: 'req1' } }
const HACKATHONS = [
  { id: 'h1', name: 'Spring Build Sprint', themes: [], timeline: [round] },
  { id: 'h2', name: 'Winter Data Jam', themes: [], timeline: [round] },
]

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  window.scrollTo = vi.fn()
  hackathonsApi.list.mockResolvedValue(HACKATHONS)
})

function renderPage(state) {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/student/submission', state }]}>
      <Routes>
        <Route path="/student/submission" element={<NewEvaluationPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Submission page: the hackathon', () => {
  it('shows the hackathon the student came from as text, with no dropdown', async () => {
    renderPage({ hackathonId: 'h2', roundIndex: 0 })
    const block = await screen.findByTestId('submission-hackathon')
    expect(block).toHaveTextContent('Hackathon')
    expect(block).toHaveTextContent('Winter Data Jam')
    expect(screen.queryByText(/admin review queue/)).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Hackathon/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Spring Build Sprint')).not.toBeInTheDocument()
    // The rest of the page works on that hackathon.
    expect(screen.getByText('Participation for h2')).toBeInTheDocument()
  })

  it('points back to the hackathon list when no hackathon was passed', async () => {
    renderPage(undefined)
    expect(await screen.findByText('Choose a hackathon first')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to hackathons' })).toHaveAttribute('href', '/hackathons')
    expect(screen.queryByRole('combobox', { name: /Hackathon/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Participation for/)).not.toBeInTheDocument()
  })

  it('points back to the list when the hackathon is not available', async () => {
    renderPage({ hackathonId: 'gone' })
    expect(await screen.findByText('Choose a hackathon first')).toBeInTheDocument()
    expect(screen.queryByText('Spring Build Sprint')).not.toBeInTheDocument()
  })
})
