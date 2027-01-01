import { describe, expect, it } from 'vitest'
import { isLinkedinPostUrl, linkedinPostAnswers } from '../linkedin'

describe('isLinkedinPostUrl', () => {
  it.each([
    'https://www.linkedin.com/posts/ravi-kumar_hackathon-activity-7212345678901234567-AbCd',
    'https://linkedin.com/posts/ravi-kumar_hackathon-activity-7212345678901234567-AbCd',
    'http://www.linkedin.com/posts/ravi_post-123',
    'https://in.linkedin.com/posts/ravi_post-123',
    'https://uk.linkedin.com/posts/ravi_post-123/',
    'https://www.linkedin.com/posts/ravi_post-123?utm_source=share&utm_medium=member_desktop',
    'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567',
    'https://www.linkedin.com/feed/update/urn:li:share:7212345678901234567/',
    'https://linkedin.com/feed/update/urn:li:ugcPost:7212345678901234567',
    'https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567?utm_source=x',
    '  https://www.linkedin.com/posts/ravi_post-123  ',
  ])('accepts a post link: %s', (value) => {
    expect(isLinkedinPostUrl(value)).toBe(true)
  })

  it.each([
    ['a profile', 'https://www.linkedin.com/in/ravi-kumar'],
    ['a company page', 'https://www.linkedin.com/company/nxtwave'],
    ['a short link', 'https://lnkd.in/abc123'],
    ['another site', 'https://example.com/posts/ravi_post-123'],
    ['a look-alike host', 'https://linkedin.com.example.com/posts/ravi_post-123'],
    ['a host ending in linkedin.com', 'https://notlinkedin.com/posts/ravi_post-123'],
    ['posts with nothing after', 'https://www.linkedin.com/posts/'],
    ['the feed', 'https://www.linkedin.com/feed/'],
    ['an update that is not a post', 'https://www.linkedin.com/feed/update/urn:li:article:123'],
    ['an update without digits', 'https://www.linkedin.com/feed/update/urn:li:activity:abc'],
    ['no scheme', 'www.linkedin.com/posts/ravi_post-123'],
    ['ftp', 'ftp://www.linkedin.com/posts/ravi_post-123'],
    ['empty', ''],
    ['nothing', undefined],
  ])('rejects %s', (_label, value) => {
    expect(isLinkedinPostUrl(value)).toBe(false)
  })
})

describe('linkedinPostAnswers', () => {
  it('picks the answers that are LinkedIn post links', () => {
    expect(
      linkedinPostAnswers({
        linkedin_post: ' https://www.linkedin.com/posts/ravi_post-123 ',
        github_link: 'https://github.com/ravi/app',
        profile: 'https://www.linkedin.com/in/ravi',
        notes: 'Hello',
      }),
    ).toEqual([['linkedin_post', 'https://www.linkedin.com/posts/ravi_post-123']])
  })

  it('is empty with no answers', () => {
    expect(linkedinPostAnswers(null)).toEqual([])
  })
})
