import { describe, expect, it } from 'vitest'
import { isVideoLink, parseVideoLink, VIDEO_LINK_ERROR, videoEmbedUrl } from '../videoLink'

const YT = 'dQw4w9WgXcQ'
const DRIVE = '1AbCdEfGhIjKlMn'

describe('parseVideoLink', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${YT}`, 'youtube', YT],
    [`https://youtube.com/watch?v=${YT}&t=10`, 'youtube', YT],
    [`https://m.youtube.com/watch?feature=share&v=${YT}`, 'youtube', YT],
    [`https://youtu.be/${YT}`, 'youtube', YT],
    [`https://youtu.be/${YT}?si=abc`, 'youtube', YT],
    [`https://www.youtube.com/shorts/${YT}`, 'youtube', YT],
    [`https://www.youtube.com/embed/${YT}/`, 'youtube', YT],
    [`  https://youtu.be/${YT}  `, 'youtube', YT],
    [`HTTPS://WWW.YOUTUBE.COM/watch?v=${YT}`, 'youtube', YT],
    [`https://drive.google.com/file/d/${DRIVE}/view`, 'drive', DRIVE],
    [`https://drive.google.com/file/d/${DRIVE}/view?usp=sharing`, 'drive', DRIVE],
    [`https://drive.google.com/file/d/${DRIVE}`, 'drive', DRIVE],
    [`https://drive.google.com/file/d/${DRIVE}/preview`, 'drive', DRIVE],
    [`https://drive.google.com/open?id=${DRIVE}`, 'drive', DRIVE],
  ])('accepts %s', (link, provider, videoId) => {
    expect(parseVideoLink(link)).toEqual({ provider, videoId })
    expect(isVideoLink(link)).toBe(true)
  })

  it.each([
    // Look-alikes and other sites
    `https://youtube.com.evil.com/watch?v=${YT}`,
    `https://evilyoutube.com/watch?v=${YT}`,
    `https://music.youtube.com/watch?v=${YT}`,
    `https://drive.google.com.evil.com/file/d/${DRIVE}/view`,
    `https://docs.google.com/file/d/${DRIVE}/view`,
    `https://vimeo.com/123456`,
    // A user name or a port
    `https://user@youtube.com/watch?v=${YT}`,
    `https://youtube.com:443/watch?v=${YT}`,
    // Not https
    `http://www.youtube.com/watch?v=${YT}`,
    `youtu.be/${YT}`,
    // Wrong ids or pages
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=',
    `https://www.youtube.com/live/${YT}`,
    `https://youtu.be/${YT}/extra`,
    'https://drive.google.com/file/d/short/view',
    `https://drive.google.com/drive/folders/${DRIVE}`,
    `https://drive.google.com/file/d/${DRIVE}/a/b`,
    '',
    'not a link',
    null,
  ])('refuses %s', (link) => {
    expect(parseVideoLink(link)).toBeNull()
    expect(isVideoLink(link)).toBe(false)
  })

  it('reads the query the way the backend does', () => {
    // parse_qs skips an empty value and decodes %XX in names and values.
    expect(parseVideoLink(`https://www.youtube.com/watch?v=&v=${YT}`)).toEqual({
      provider: 'youtube',
      videoId: YT,
    })
    expect(parseVideoLink(`https://www.youtube.com/watch?%76=${YT}`)?.videoId).toBe(YT)
  })

  it('uses the backend error text', () => {
    expect(VIDEO_LINK_ERROR).toBe('Enter a YouTube or Google Drive video link.')
  })
})

describe('videoEmbedUrl', () => {
  it('plays YouTube in the no-cookie player and Drive in its preview page', () => {
    expect(videoEmbedUrl('youtube', YT)).toBe(`https://www.youtube-nocookie.com/embed/${YT}`)
    expect(videoEmbedUrl('drive', DRIVE)).toBe(`https://drive.google.com/file/d/${DRIVE}/preview`)
  })

  it('gives null without a known provider and an id', () => {
    expect(videoEmbedUrl('vimeo', '123')).toBeNull()
    expect(videoEmbedUrl('youtube', '')).toBeNull()
    expect(videoEmbedUrl(undefined, YT)).toBeNull()
  })
})
