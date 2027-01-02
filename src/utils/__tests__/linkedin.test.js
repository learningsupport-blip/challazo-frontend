import { describe, expect, it } from 'vitest'
import { isLinkedinPostUrl, linkedinPostAnswers } from '../linkedin'

// The backend's own lists (challazo-backend tests/test_linkedin_url_field.py),
// so the form and the backend agree.
const BACKEND_GOOD = [
  'https://www.linkedin.com/posts/asha-rao_hackathon-demo-activity-7190000000000000000-AbCd',
  'https://linkedin.com/posts/asha-rao_hackathon-activity-7190000000000000000-AbCd',
  'http://www.linkedin.com/posts/asha-rao_hackathon-activity-7190000000000000000-AbCd',
  'https://in.linkedin.com/posts/asha-rao_hackathon-activity-7190000000000000000-AbCd',
  'https://www.linkedin.com/posts/asha-rao_hackathon-activity-719/',
  'https://www.linkedin.com/posts/asha-rao_hackathon-activity-719?utm_source=share',
  'https://www.linkedin.com/feed/update/urn:li:activity:7190000000000000000',
  'https://www.linkedin.com/feed/update/urn:li:activity:7190000000000000000/',
  'https://www.linkedin.com/feed/update/urn:li:share:7190000000000000000',
  'https://www.linkedin.com/feed/update/urn:li:ugcPost:7190000000000000000?utm_medium=x',
  'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7190000000000000000',
  '  https://www.linkedin.com/posts/asha-rao_demo-activity-719  ',
]

const BACKEND_BAD = [
  'https://www.linkedin.com/in/asha-rao',
  'https://www.linkedin.com/in/asha-rao/recent-activity/all/',
  'https://www.linkedin.com/company/nxtwave',
  'https://www.linkedin.com/',
  'https://www.linkedin.com/posts/',
  'https://www.linkedin.com/feed/',
  'https://www.linkedin.com/feed/update/urn:li:activity:abc',
  'https://www.linkedin.com/feed/update/urn:li:comment:7190000000000000000',
  'https://lnkd.in/gAbCdEf',
  'https://github.com/asha/demo',
  'https://www.linkedin.com.evil.com/posts/asha-rao_demo-activity-719',
  'https://notlinkedin.com/posts/asha-rao_demo-activity-719',
  'https://user@www.linkedin.com/posts/asha-rao_demo-activity-719',
  'ftp://www.linkedin.com/posts/asha-rao_demo-activity-719',
  'www.linkedin.com/posts/asha-rao_demo-activity-719',
  'linkedin',
  '',
  null,
  undefined,
]

describe('isLinkedinPostUrl: the backend’s lists', () => {
  it.each(BACKEND_GOOD)('accepts %s', (value) => {
    expect(isLinkedinPostUrl(value)).toBe(true)
  })

  it.each(BACKEND_BAD)('refuses %s', (value) => {
    expect(isLinkedinPostUrl(value)).toBe(false)
  })
})

describe('isLinkedinPostUrl: a URL-encoded urn', () => {
  it.each([
    'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A7190000000000000000',
    'https://www.linkedin.com/feed/update/urn%3ali%3aactivity%3a7190000000000000000',
    'https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A719/',
    'https://www.linkedin.com/feed/update/urn%3Ali%3AugcPost%3A719?utm_source=share',
  ])('accepts %s', (value) => {
    expect(isLinkedinPostUrl(value)).toBe(true)
  })

  it.each([
    'https://www.linkedin.com/feed/update/urn%3Ali%3Acomment%3A719',
    'https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3Aabc',
    // An encoded "/" inside the slug is still a "/".
    'https://www.linkedin.com/posts/a%2Fb',
  ])('refuses %s', (value) => {
    expect(isLinkedinPostUrl(value)).toBe(false)
  })
})

describe('isLinkedinPostUrl: look-alikes, user names and ports', () => {
  it.each([
    ['a longer host', 'https://www.linkedin.com.evil.com/posts/x'],
    ['linkedin.com under another site', 'https://linkedin.com.evil.com/posts/x'],
    ['linkedin.com in the path', 'https://evil.com/linkedin.com/posts/x'],
    ['linkedin.com in the query', 'https://evil.com?x=linkedin.com/posts/x'],
    ['linkedin.com as the user name', 'https://www.linkedin.com@evil.com/posts/x'],
    ['a user name', 'https://user@www.linkedin.com/posts/x'],
    ['a user name and password', 'https://user:pass@www.linkedin.com/posts/x'],
    ['another site as the user name', 'https://evil.com@www.linkedin.com/posts/x'],
    ['a port', 'https://www.linkedin.com:8080/posts/x'],
    ['the default port', 'https://www.linkedin.com:443/posts/x'],
    ['an empty port', 'https://www.linkedin.com:/posts/x'],
    ['a trailing dot', 'https://www.linkedin.com./posts/x'],
    ['two subdomains', 'https://sub.in.linkedin.com/posts/x'],
  ])('refuses %s', (_label, value) => {
    expect(isLinkedinPostUrl(value)).toBe(false)
  })
})

describe('isLinkedinPostUrl: read the way the backend reads it', () => {
  it.each([
    ['a capital host', 'https://WWW.LinkedIn.com/posts/x'],
    ['a capital scheme', 'HTTPS://www.linkedin.com/posts/x'],
    ['an encoded letter', 'https://www.linkedin.com/%70osts/x'],
  ])('accepts %s', (_label, value) => {
    expect(isLinkedinPostUrl(value)).toBe(true)
  })

  it.each([
    // The browser would resolve these to /posts/x; the backend does not.
    ['a ".." that leads to a post', 'https://www.linkedin.com/in/../posts/x'],
    ['backslashes', 'https://www.linkedin.com\\posts\\x'],
    ['no "//"', 'https:www.linkedin.com/posts/x'],
    ['one "/"', 'https:/www.linkedin.com/posts/x'],
    ['a space in the slug', 'https://www.linkedin.com/posts/a%20b'],
    ['a capital path', 'https://www.linkedin.com/POSTS/x'],
  ])('refuses %s', (_label, value) => {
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
