import { useRef, useState } from 'react'
import { resourcesApi } from '../../api/resources'
import { formatFileSize } from '../../utils/format'
import { OTHER_TOPIC } from '../../utils/resourceTopics'
import {
  RESOURCE_VIDEO_ACCEPT,
  RESOURCE_VIDEO_HINT,
  resourceVideoError,
} from '../../utils/resourceVideo'
import { uploadVideoToStorage } from '../../utils/videoUpload'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Input, { Select, Textarea } from '../ui/Input'
import Modal from '../ui/Modal'
import modalStyles from '../ui/Modal.module.css'

const FIELDS = ['title', 'description', 'video', 'topic', 'custom_topic']

// What the backend's answers are about, when they do not name a field.
const VIDEO_ERRORS = ['video', 'upload', 'unsupported video format', 'video_path']
const CUSTOM_TOPIC_ERRORS = ['custom topic']

const STAGE_LABELS = {
  preparing: 'Preparing secure upload…',
  uploading: 'Uploading video…',
  saving: 'Saving…',
}

function formFor(resource) {
  return {
    title: resource?.title || '',
    description: resource?.description || '',
    topic: resource?.topic || '',
    custom_topic: resource?.custom_topic || '',
  }
}

function checkForm(form, file, editing) {
  const errors = {}
  if (!form.title.trim()) errors.title = 'Enter a title.'
  if (file || !editing) {
    const videoError = resourceVideoError(file)
    if (videoError) errors.video = videoError
  }
  if (!form.topic) errors.topic = 'Choose a topic.'
  if (form.topic === OTHER_TOPIC && !form.custom_topic.trim()) {
    errors.custom_topic = 'Enter a custom topic.'
  }
  return errors
}

/** The backend's answer as errors under the fields, or null when it names none. */
function fieldErrorsFrom(error) {
  const detail = error?.data?.detail
  if (Array.isArray(detail)) {
    const errors = {}
    for (const item of detail) {
      let field = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : null
      if (field === 'video_path' || field === 'filename' || field === 'size') field = 'video'
      if (FIELDS.includes(field) && !errors[field]) errors[field] = item.msg
    }
    return Object.keys(errors).length ? errors : null
  }
  const message = String(error?.message || '')
  const lower = message.toLowerCase()
  if (CUSTOM_TOPIC_ERRORS.some((word) => lower.includes(word))) return { custom_topic: message }
  if (VIDEO_ERRORS.some((word) => lower.includes(word))) return { video: message }
  return null
}

/**
 * Add or edit one resource. `resource` is null to add. A picked video is
 * uploaded first (signed link, then PUT with progress), then `onSave(payload)`
 * saves the resource with its video_path. Editing without a new video keeps
 * the old one.
 */
export default function ResourceFormModal({ resource, topics, topicsError, onReloadTopics, onSave, onClose }) {
  const editing = Boolean(resource)
  const [form, setForm] = useState(() => formFor(resource))
  const [file, setFile] = useState(null)
  // The last finished upload, so a failed save does not upload the same file again.
  const [uploaded, setUploaded] = useState(null)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [stage, setStage] = useState(null)
  const [percent, setPercent] = useState(0)
  const abortRef = useRef(null)

  const busy = stage !== null

  const set = (field) => (event) => {
    const { value } = event.target
    setForm((current) => ({ ...current, [field]: value }))
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
  }

  const pickFile = (event) => {
    const picked = event.target.files?.[0] || null
    setFile(picked)
    setUploaded(null)
    setErrors((current) => ({ ...current, video: picked ? resourceVideoError(picked) || undefined : undefined }))
  }

  const uploadPicked = async (signal) => {
    if (uploaded?.file === file) return uploaded.videoPath
    setStage('preparing')
    setPercent(0)
    const plan = await resourcesApi.uploadUrl(file, { signal })
    setStage('uploading')
    await uploadVideoToStorage(file, plan, { signal, onProgress: setPercent })
    setUploaded({ file, videoPath: plan.video_path })
    return plan.video_path
  }

  const save = async () => {
    const found = checkForm(form, file, editing)
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return

    const controller = new AbortController()
    abortRef.current = controller
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        topic: form.topic,
        custom_topic: form.topic === OTHER_TOPIC ? form.custom_topic.trim() : null,
      }
      if (file) payload.video_path = await uploadPicked(controller.signal)
      setStage('saving')
      await onSave(payload)
    } catch (saveError) {
      setStage(null)
      if (saveError?.name === 'AbortError') return
      const fieldErrors = fieldErrorsFrom(saveError)
      if (fieldErrors) setErrors(fieldErrors)
      else setFormError(saveError?.message || 'Unable to save this resource.')
    } finally {
      abortRef.current = null
    }
  }

  const cancel = () => {
    abortRef.current?.abort()
    onClose()
  }

  // Keep a saved topic selectable even if the list has not loaded.
  const options = topics || []
  const missingTopic = form.topic && !options.some((topic) => topic.key === form.topic)

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={editing ? 'Edit resource' : 'Add resource'}
      className={modalStyles.scrollable}
      footer={
        <>
          <Button variant="ghost" onClick={cancel}>Cancel</Button>
          <Button variant="accent" loading={busy && stage !== 'uploading'} disabled={busy} onClick={save}>
            {stage === 'uploading'
              ? `Uploading… ${percent}%`
              : busy
                ? STAGE_LABELS[stage]
                : editing ? 'Save changes' : 'Add resource'}
          </Button>
        </>
      }
    >
      <div className="stack-md">
        {formError && <Alert variant="danger">{formError}</Alert>}
        <Input
          label="Title"
          required
          maxLength={150}
          value={form.title}
          onChange={set('title')}
          error={errors.title}
          disabled={busy}
        />
        <Textarea
          label="Description"
          rows={3}
          maxLength={1000}
          value={form.description}
          onChange={set('description')}
          error={errors.description}
          disabled={busy}
        />
        <Input
          label={editing ? 'Replace video' : 'Video'}
          required={!editing}
          type="file"
          accept={RESOURCE_VIDEO_ACCEPT}
          onChange={pickFile}
          error={errors.video}
          hint={
            file
              ? `${file.name} · ${formatFileSize(file.size)}`
              : editing
                ? `Leave empty to keep the current video. ${RESOURCE_VIDEO_HINT}`
                : RESOURCE_VIDEO_HINT
          }
          disabled={busy}
        />
        {stage === 'uploading' && (
          <div className="resource-upload" aria-live="polite">
            <span>Uploading video… {percent}%. Keep this window open.</span>
            <div
              className="resource-progress__bar"
              role="progressbar"
              aria-label="Video upload"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <span style={{ width: `${percent}%` }} />
            </div>
          </div>
        )}
        <Select
          label="Topic"
          required
          value={form.topic}
          onChange={set('topic')}
          error={errors.topic || (topicsError ? 'Unable to load topics.' : undefined)}
          disabled={busy}
        >
          <option value="">{topics ? 'Choose a topic' : 'Loading topics…'}</option>
          {options.map((topic) => (
            <option key={topic.key} value={topic.key}>{topic.name}</option>
          ))}
          {missingTopic && <option value={form.topic}>{form.topic}</option>}
        </Select>
        {topicsError && (
          <div>
            <Button size="sm" variant="ghost" onClick={onReloadTopics}>Load topics again</Button>
          </div>
        )}
        {form.topic === OTHER_TOPIC && (
          <Input
            label="Custom topic"
            required
            maxLength={60}
            value={form.custom_topic}
            onChange={set('custom_topic')}
            error={errors.custom_topic}
            disabled={busy}
          />
        )}
      </div>
    </Modal>
  )
}
