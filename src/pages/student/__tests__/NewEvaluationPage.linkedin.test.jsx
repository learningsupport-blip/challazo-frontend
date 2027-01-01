import { useEffect } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import NewEvaluationPage from '../NewEvaluationPage'
import { hackathonsApi } from '../../../api/hackathons'
import { evaluationApi } from '../../../api/evaluation'
import { clearQueryCache } from '../../../lib/queryCache'

// Every API module the page touches is mocked: no test reaches a backend.
vi.mock('../../../api/hackathons', () => ({ hackathonsApi: { list: vi.fn() } }))
vi.mock('../../../api/evaluation', () => ({
  evaluationApi: { getAcceptedVideoTypes: vi.fn() },
}))
vi.mock('../../../lib/logrocket', () => ({ captureError: vi.fn(), trackEvent: vi.fn() }))
vi.mock('../../../components/evaluation/ScreenRecorder', () => ({ default: () => null }))
// The student may submit this round. One object, so React skips the repeat
// updates when the page passes a new onState each render.
const CAN_SUBMIT = { can_submit: true }
vi.mock('../../../components/hackathons/ParticipationPanel', () => ({
  default: function ParticipationPanel({ onState }) {
    useEffect(() => {
      onState(CAN_SUBMIT)
    }, [onState])
    return null
  },
}))

const LINKEDIN_ERROR = 'Enter a LinkedIn post link, like https://www.linkedin.com/posts/...'

const HACKATHON = {
  id: 'h1',
  name: 'Build Week',
  themes: [{ id: 't1', name: 'AI' }],
  timeline: [
    {
      title: 'Round 1',
      round_index: 0,
      working_demo_video_required: false,
      evaluation_requirement: {
        id: 'r1',
        name: 'Share your post',
        fields: [
          {
            key: 'linkedin_post',
            label: 'LinkedIn post',
            field_type: 'linkedin_url',
            is_required: true,
          },
        ],
      },
    },
  ],
}

function renderPage() {
  const user = userEvent.setup()
  // Opened from the hackathon's round, as its Submit button does.
  render(
    <MemoryRouter initialEntries={[{ pathname: '/submit', state: { hackathonId: 'h1' } }]}>
      <NewEvaluationPage />
    </MemoryRouter>,
  )
  return user
}

const linkInput = () => screen.findByPlaceholderText('https://www.linkedin.com/posts/...')

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  hackathonsApi.list.mockResolvedValue([HACKATHON])
  evaluationApi.getAcceptedVideoTypes.mockResolvedValue({})
})

describe('New submission: LinkedIn URL field', () => {
  it('shows a URL input with the LinkedIn placeholder', async () => {
    renderPage()

    const input = await linkInput()
    expect(input).toHaveAttribute('type', 'url')
  })

  it.each([
    ['a profile link', 'https://www.linkedin.com/in/ravi-kumar'],
    ['a short link', 'https://lnkd.in/abc123'],
    ['another site', 'https://example.com/posts/ravi'],
  ])('refuses %s with the error under the field', async (_label, link) => {
    const user = renderPage()
    await user.type(await linkInput(), link)
    await user.click(screen.getByRole('button', { name: /Continue to submit/ }))

    const error = await screen.findByText(LINKEDIN_ERROR)
    expect(error.closest('.field')).toContainElement(await linkInput())
    expect(screen.getByText('Complete the required fields before continuing.')).toBeInTheDocument()
  })

  it('accepts a post link and moves on', async () => {
    const user = renderPage()
    await user.type(
      await linkInput(),
      'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567',
    )
    await user.click(screen.getByRole('button', { name: /Continue to submit/ }))

    expect(screen.queryByText(LINKEDIN_ERROR)).not.toBeInTheDocument()
    expect(screen.queryByText('Complete the required fields before continuing.')).not.toBeInTheDocument()
  })

  it('uses the admin’s own placeholder when set', async () => {
    const field = { ...HACKATHON.timeline[0].evaluation_requirement.fields[0], placeholder: 'Your post' }
    hackathonsApi.list.mockResolvedValue([
      {
        ...HACKATHON,
        timeline: [
          {
            ...HACKATHON.timeline[0],
            evaluation_requirement: { ...HACKATHON.timeline[0].evaluation_requirement, fields: [field] },
          },
        ],
      },
    ])
    renderPage()

    expect(await screen.findByPlaceholderText('Your post')).toHaveAttribute('type', 'url')
  })
})
