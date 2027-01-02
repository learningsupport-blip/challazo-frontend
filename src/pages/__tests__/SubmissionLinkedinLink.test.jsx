import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AdminSubmissionDetailPage from '../admin/AdminSubmissionDetailPage'
import EvaluatorSubmissionDetailPage from '../evaluator/EvaluatorSubmissionDetailPage'
import { evaluationApi } from '../../api/evaluation'
import { hackathonsApi } from '../../api/hackathons'
import { clearQueryCache } from '../../lib/queryCache'

// Every API module the pages touch is mocked: no test reaches a backend.
vi.mock('../../api/evaluation', () => ({ evaluationApi: { getSubmission: vi.fn() } }))
vi.mock('../../api/hackathons', () => ({ hackathonsApi: { get: vi.fn() } }))
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { role: 'super_admin', permissions: [] } }),
}))
vi.mock('../../lib/logrocket', () => ({ captureError: vi.fn(), trackEvent: vi.fn() }))

const POST_LINK = 'https://www.linkedin.com/posts/ravi-kumar_build-week-activity-7212345678901234567-AbCd'

const SUBMISSION = {
  id: 's1',
  hackathon_id: 'h1',
  status: 'completed',
  problem_statement: 'Students lose track of deadlines',
  solution_description: 'A study planner',
  github_link: 'https://github.com/ravi/planner',
  field_answers: {
    solution_description: 'A study planner',
    linkedin_post: POST_LINK,
  },
}

function renderAt(Page) {
  render(
    <MemoryRouter initialEntries={['/submissions/s1']}>
      <Routes>
        <Route path="/submissions/:submissionId" element={<Page />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  evaluationApi.getSubmission.mockResolvedValue(SUBMISSION)
  hackathonsApi.get.mockResolvedValue({ id: 'h1', name: 'Build Week', timeline: [] })
})

describe.each([
  ['admin', AdminSubmissionDetailPage],
  ['evaluator', EvaluatorSubmissionDetailPage],
])('The %s submission page', (_who, Page) => {
  it('shows the LinkedIn post as a link that opens in a new tab, like GitHub', async () => {
    renderAt(Page)

    const link = await screen.findByRole('link', { name: POST_LINK })
    expect(link).toHaveAttribute('href', POST_LINK)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noreferrer')
    expect(link.closest('.admin-response-block')).toHaveTextContent('LinkedIn post')

    const github = screen.getByRole('link', { name: SUBMISSION.github_link })
    expect(github).toHaveAttribute('target', '_blank')
  })

  it('shows the link only once', async () => {
    renderAt(Page)

    await screen.findByRole('link', { name: POST_LINK })
    expect(screen.getAllByText(POST_LINK)).toHaveLength(1)
  })
})
