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
  evaluationApi: { getAcceptedVideoTypes: vi.fn(), createSubmission: vi.fn() },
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
const LINKEDIN_HINT = 'On your LinkedIn post, click ⋯ → Copy link to post, and paste it here.'
const POST_LINK = 'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567'

const LINKEDIN_FIELD = {
  key: 'linkedin_post',
  label: 'LinkedIn post',
  field_type: 'linkedin_url',
  is_required: true,
}

function hackathonWith(fields) {
  return {
    id: 'h1',
    name: 'Build Week',
    themes: [{ id: 't1', name: 'AI' }],
    timeline: [
      {
        title: 'Round 1',
        round_index: 0,
        working_demo_video_required: false,
        evaluation_requirement: { id: 'r1', name: 'Share your post', fields },
      },
    ],
  }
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

const linkInput = () => screen.findByLabelText(/^LinkedIn post/)
const continueButton = () => screen.getByRole('button', { name: /Continue to submit/ })

beforeEach(() => {
  vi.clearAllMocks()
  clearQueryCache()
  hackathonsApi.list.mockResolvedValue([hackathonWith([LINKEDIN_FIELD])])
  evaluationApi.getAcceptedVideoTypes.mockResolvedValue({})
  evaluationApi.createSubmission.mockResolvedValue({ id: 's1' })
})

describe('New submission: LinkedIn URL field', () => {
  it('shows a URL input with the copy-link help and no placeholder', async () => {
    renderPage()

    const input = await linkInput()
    expect(input).toHaveAttribute('type', 'url')
    expect(input).not.toHaveAttribute('placeholder')
    expect(screen.getByText(LINKEDIN_HINT).closest('.field')).toContainElement(input)
  })

  it('shows the admin’s own description and placeholder instead', async () => {
    hackathonsApi.list.mockResolvedValue([
      hackathonWith([
        { ...LINKEDIN_FIELD, description: 'Paste your launch post.', placeholder: 'Your post' },
      ]),
    ])
    renderPage()

    const input = await linkInput()
    expect(input).toHaveAttribute('placeholder', 'Your post')
    expect(screen.getByText('Paste your launch post.')).toBeInTheDocument()
    expect(screen.queryByText(LINKEDIN_HINT)).not.toBeInTheDocument()
  })

  it.each([
    ['a profile link', 'https://www.linkedin.com/in/ravi-kumar'],
    ['a short link', 'https://lnkd.in/abc123'],
    ['another site', 'https://example.com/posts/ravi'],
  ])('refuses %s with the error under the field', async (_label, link) => {
    const user = renderPage()
    await user.type(await linkInput(), link)
    await user.click(continueButton())

    const error = await screen.findByText(LINKEDIN_ERROR)
    expect(error.closest('.field')).toContainElement(await linkInput())
    expect(screen.getByText('Complete the required fields before continuing.')).toBeInTheDocument()
  })

  it('accepts a post link and moves on', async () => {
    const user = renderPage()
    await user.type(await linkInput(), POST_LINK)
    await user.click(continueButton())

    expect(screen.queryByText(LINKEDIN_ERROR)).not.toBeInTheDocument()
    expect(screen.queryByText('Complete the required fields before continuing.')).not.toBeInTheDocument()
  })
})

describe('New submission: where the LinkedIn answer is saved', () => {
  async function submit(user) {
    await user.click(continueButton())
    await user.click(await screen.findByRole('button', { name: 'Submit your project' }))
    expect(evaluationApi.createSubmission).toHaveBeenCalledTimes(1)
    return evaluationApi.createSubmission.mock.calls[0][1]
  }

  it('keeps the link out of the solution description, but in field_answers', async () => {
    hackathonsApi.list.mockResolvedValue([
      hackathonWith([
        { key: 'solution_description', label: 'Solution', field_type: 'textarea', is_required: true },
        { key: 'team_notes', label: 'Team notes', field_type: 'text', is_required: false },
        LINKEDIN_FIELD,
      ]),
    ])
    const user = renderPage()
    await user.type(await screen.findByLabelText(/^Solution/), 'A study planner')
    await user.type(screen.getByLabelText(/^Team notes/), 'Built in a week')
    await user.type(await linkInput(), POST_LINK)

    const sent = await submit(user)

    expect(sent.solution_description).toBe(
      'A study planner\n\nAdditional requirement responses:\nTeam notes: Built in a week',
    )
    expect(sent.solution_description).not.toContain('linkedin.com')
    expect(sent.field_answers).toEqual({
      solution_description: 'A study planner',
      team_notes: 'Built in a week',
      linkedin_post: POST_LINK,
    })
  })

  it('leaves it out of the summary too, when there is no solution field', async () => {
    hackathonsApi.list.mockResolvedValue([
      hackathonWith([
        { key: 'team_notes', label: 'Team notes', field_type: 'text', is_required: true },
        LINKEDIN_FIELD,
      ]),
    ])
    const user = renderPage()
    await user.type(await screen.findByLabelText(/^Team notes/), 'Built in a week')
    await user.type(await linkInput(), POST_LINK)

    const sent = await submit(user)

    expect(sent.solution_description).toBe('Team notes: Built in a week')
    expect(sent.field_answers.linkedin_post).toBe(POST_LINK)
  })

  it('still sends some text when the link is the only answer', async () => {
    const user = renderPage()
    await user.type(await linkInput(), POST_LINK)

    const sent = await submit(user)

    // The backend needs a non-empty solution_description.
    expect(sent.solution_description).toBe('Submission responses for Share your post')
    expect(sent.field_answers).toEqual({ linkedin_post: POST_LINK })
  })
})
