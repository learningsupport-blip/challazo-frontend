/** Shown under a "LinkedIn URL" field when the link is not a post. */
export const LINKEDIN_URL_ERROR =
  'Enter a LinkedIn post link, like https://www.linkedin.com/posts/...'

export const LINKEDIN_URL_PLACEHOLDER = 'https://www.linkedin.com/posts/...'

const POST_PATH = /^\/(posts\/[^/]+|feed\/update\/urn:li:(activity|share|ugcPost):\d+)\/?$/

/**
 * Is this a link to a LinkedIn post? The same rules as the backend:
 * linkedin.com/posts/... or linkedin.com/feed/update/urn:li:(activity|share|
 * ugcPost):<digits>, with or without www or a country subdomain (in., uk.),
 * over http or https. Profiles (/in/...), company pages, lnkd.in and other
 * sites are not posts.
 */
export function isLinkedinPostUrl(value) {
  let url
  try {
    url = new URL(String(value ?? '').trim())
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (!/^([a-z0-9-]+\.)?linkedin\.com$/.test(url.hostname)) return false
  return POST_PATH.test(url.pathname)
}

/**
 * The answers that are LinkedIn post links, as `[key, url]` pairs. A
 * submission keeps only key → value, so a "LinkedIn URL" answer is found by
 * its value: the student form and the backend let only post links through.
 */
export function linkedinPostAnswers(fieldAnswers) {
  return Object.entries(fieldAnswers || {})
    .map(([key, value]) => [key, String(value ?? '').trim()])
    .filter(([, value]) => isLinkedinPostUrl(value))
}
