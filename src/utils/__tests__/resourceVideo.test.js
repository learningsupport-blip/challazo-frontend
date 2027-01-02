import { describe, expect, it } from 'vitest'
import {
  RESOURCE_VIDEO_ACCEPT,
  RESOURCE_VIDEO_HINT,
  RESOURCE_VIDEO_MAX_BYTES,
  resourceVideoError,
} from '../resourceVideo'
import { OTHER_TOPIC, resourceTopicLabel, topicName } from '../resourceTopics'

function fileOf(name, type, size = 1024) {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('resourceVideoError', () => {
  it.each([
    ['demo.mp4', 'video/mp4'],
    ['demo.mov', 'video/quicktime'],
    ['demo.webm', 'video/webm;codecs=vp9'],
    ['demo.mkv', 'video/x-matroska'],
    ['demo.avi', 'video/avi'],
    // Some pickers send no real type: the file name decides, like the backend.
    ['demo.MP4', 'application/octet-stream'],
    ['demo.ogv', ''],
  ])('accepts %s (%s)', (name, type) => {
    expect(resourceVideoError(fileOf(name, type))).toBe('')
  })

  it('refuses a file that is not a video', () => {
    expect(resourceVideoError(fileOf('notes.pdf', 'application/pdf'))).toBe(
      'Choose a video file: MP4, MOV, WebM, MKV, MPEG, OGV or AVI.',
    )
    expect(resourceVideoError(fileOf('clip.flv', 'video/x-flv'))).not.toBe('')
  })

  it('refuses an empty file and no file', () => {
    expect(resourceVideoError(fileOf('demo.mp4', 'video/mp4', 0))).toBe(
      'The selected video is empty. Choose another file.',
    )
    expect(resourceVideoError(null)).toBe('Choose a video to upload.')
  })

  it('refuses a file over 500 MB with the student upload message', () => {
    const big = fileOf('demo.mp4', 'video/mp4', RESOURCE_VIDEO_MAX_BYTES + 1)
    expect(resourceVideoError(big)).toMatch(/^Choose a video smaller than 500(\.0)? MB\. The selected file is /)
    expect(resourceVideoError(fileOf('demo.mp4', 'video/mp4', RESOURCE_VIDEO_MAX_BYTES))).toBe('')
  })

  it('lists every accepted type and extension for the file picker', () => {
    for (const part of ['video/mp4', '.mp4', 'video/quicktime', '.mov', 'video/webm', '.webm', '.mkv', '.avi']) {
      expect(RESOURCE_VIDEO_ACCEPT.split(',')).toContain(part)
    }
    expect(RESOURCE_VIDEO_HINT).toMatch(/^Accepted video formats: .* · Maximum 500/)
  })
})

describe('resource topics', () => {
  it('shows the custom text for Other and the name for the fixed topics', () => {
    expect(resourceTopicLabel({ topic: OTHER_TOPIC, custom_topic: 'Team building' })).toBe('Team building')
    expect(resourceTopicLabel({ topic: OTHER_TOPIC, custom_topic: null })).toBe('Other')
    expect(resourceTopicLabel({ topic: 'testing_refinement' })).toBe('Testing & Refinement')
    expect(topicName('new_topic')).toBe('New topic')
  })
})
