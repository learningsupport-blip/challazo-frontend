/** Shown under a "LinkedIn URL" field when the link is not a post. */
export const LINKEDIN_URL_ERROR =
  'Enter a LinkedIn post link, like https://www.linkedin.com/posts/...'

/** Under a "LinkedIn URL" field when the admin wrote no description. */
export const LINKEDIN_URL_HINT =
  'On your LinkedIn post, click ⋯ → Copy link to post, and paste it here.'

/*
 * A copy of the backend's is_linkedin_post_url (app/utils/linkedin.py), so the
 * form refuses exactly what the backend refuses. It splits the link the way
 * Python's urllib.parse.urlsplit does, not with new URL(): that one drops
 * default ports, resolves "..", reads "\" as "/" and keeps %3A encoded, so it
 * would accept or refuse other links than the backend.
 */

// Python's str.isspace() characters: what str.strip() removes and \s matches.
const WS = '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const EDGE_SPACE = new RegExp(`^[${WS}]+|[${WS}]+$`, 'g')

// linkedin.com, www.linkedin.com or a country site such as in.linkedin.com.
const HOST = /^(?:[a-z0-9-]+\.)?linkedin\.com$/
// /posts/<slug> or /feed/update/urn:li:(activity|share|ugcPost):<id>. Python's
// \d is any Unicode digit, and its $ also matches before a final newline.
const POST_PATH = new RegExp(
  `^/(?:posts/[^/${WS}]+|feed/update/urn:li:(?:activity|share|ugcPost):\\p{Nd}+)/?\\n?$`,
  'u',
)

const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*$/

/** urlsplit's scheme, netloc and path (Python 3.12). */
function splitUrl(text) {
  // urlsplit drops leading C0 controls and spaces, and every tab and newline.
  let start = 0
  while (start < text.length && text.charCodeAt(start) <= 0x20) start += 1
  let url = text.slice(start).replace(/[\t\r\n]/g, '')
  let scheme = ''
  const colon = url.indexOf(':')
  if (colon > 0 && SCHEME.test(url.slice(0, colon))) {
    scheme = url.slice(0, colon).toLowerCase()
    url = url.slice(colon + 1)
  }
  let netloc = ''
  if (url.startsWith('//')) {
    const rest = url.slice(2)
    const end = rest.search(/[/?#]/)
    netloc = end === -1 ? rest : rest.slice(0, end)
    url = end === -1 ? '' : rest.slice(end)
  }
  const path = url.split('#', 1)[0].split('?', 1)[0]
  return { scheme, netloc, path }
}

/** Python's urllib.parse.unquote: %XX as UTF-8, bad bytes as U+FFFD, the rest kept. */
function unquote(text) {
  return text.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    const bytes = new Uint8Array(run.length / 3)
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16)
    return new TextDecoder().decode(bytes)
  })
}

/**
 * Is this a link to one LinkedIn post? linkedin.com/posts/... or
 * linkedin.com/feed/update/urn:li:(activity|share|ugcPost):<digits> (the urn
 * may be URL-encoded), with or without www or a country subdomain, over http
 * or https. Profiles (/in/...), company pages, lnkd.in, other sites,
 * look-alikes (linkedin.com.evil.com) and links with a user name or port are
 * not.
 */
export function isLinkedinPostUrl(value) {
  const text = String(value ?? '').replace(EDGE_SPACE, '')
  const { scheme, netloc, path } = splitUrl(text)
  if (scheme !== 'http' && scheme !== 'https') return false
  // No user, password or port: the whole netloc must be the host.
  if (!HOST.test(netloc.toLowerCase())) return false
  return POST_PATH.test(unquote(path))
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
