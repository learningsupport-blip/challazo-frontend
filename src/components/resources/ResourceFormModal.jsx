import { useState } from 'react'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Input, { Select, Textarea } from '../ui/Input'
import Modal from '../ui/Modal'
import modalStyles from '../ui/Modal.module.css'
import { isVideoLink, VIDEO_LINK_ERROR } from '../../utils/videoLink'

const FIELDS = ['title', 'description', 'video_url', 'topic']

function formFor(resource) {
  return {
    title: resource?.title || '',
    description: resource?.description || '',
    video_url: resource?.video_url || '',
    topic: resource?.topic || '',
  }
}

function checkForm(form) {
  const errors = {}
  if (!form.title.trim()) errors.title = 'Enter a title.'
  if (!isVideoLink(form.video_url)) errors.video_url = VIDEO_LINK_ERROR
  if (!form.topic) errors.topic = 'Choose a topic.'
  return errors
}

/** The backend's answer as errors under the fields, or null when it names none. */
function fieldErrorsFrom(error) {
  if (error?.message === VIDEO_LINK_ERROR) return { video_url: VIDEO_LINK_ERROR }
  const detail = error?.data?.detail
  if (!Array.isArray(detail)) return null
  const errors = {}
  for (const item of detail) {
    const field = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : null
    if (FIELDS.includes(field) && !errors[field]) errors[field] = item.msg
  }
  return Object.keys(errors).length ? errors : null
}

/**
 * Add or edit one resource. `resource` is null to add. `onSave(payload)` sends
 * it and resolves when saved; a failure shows under the field it names.
 */
export default function ResourceFormModal({ resource, topics, topicsError, onReloadTopics, onSave, onClose }) {
  const [form, setForm] = useState(() => formFor(resource))
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  const set = (field) => (event) => {
    const { value } = event.target
    setForm((current) => ({ ...current, [field]: value }))
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
  }

  const save = async () => {
    const found = checkForm(form)
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      await onSave({
        title: form.title.trim(),
        description: form.description.trim(),
        video_url: form.video_url.trim(),
        topic: form.topic,
      })
    } catch (saveError) {
      const fieldErrors = fieldErrorsFrom(saveError)
      if (fieldErrors) setErrors(fieldErrors)
      else setFormError(saveError?.message || 'Unable to save this resource.')
      setSaving(false)
    }
  }

  // Keep a saved topic selectable even if the list has not loaded.
  const options = topics || []
  const missingTopic = form.topic && !options.some((topic) => topic.key === form.topic)

  return (
    <Modal
      open
      onClose={saving ? undefined : onClose}
      title={resource ? 'Edit resource' : 'Add resource'}
      className={modalStyles.scrollable}
      footer={
        <>
          <Button variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button variant="accent" loading={saving} onClick={save}>
            {resource ? 'Save changes' : 'Add resource'}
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
        />
        <Textarea
          label="Description"
          rows={3}
          maxLength={1000}
          value={form.description}
          onChange={set('description')}
          error={errors.description}
        />
        <Input
          label="Video link"
          required
          type="url"
          inputMode="url"
          maxLength={500}
          value={form.video_url}
          onChange={set('video_url')}
          error={errors.video_url}
          hint="A YouTube or Google Drive video link."
        />
        <Select
          label="Topic"
          required
          value={form.topic}
          onChange={set('topic')}
          error={errors.topic || (topicsError ? 'Unable to load topics.' : undefined)}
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
      </div>
    </Modal>
  )
}
