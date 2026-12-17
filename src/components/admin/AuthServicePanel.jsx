import { useEffect, useState } from 'react'
import { adminApi } from '../../api/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Card, { CardBody, CardHeader } from '../ui/Card'
import Icon from '../ui/Icon'
import { LoadingBlock } from '../ui/Spinner'

/**
 * Super Admin: "Use new auth service". On, student sign-up, login and profile
 * completion go to the new auth service; off, everything works as before.
 * Login still falls back to the existing one, so Super Admin and staff can
 * always sign in and turn it off again.
 *
 * Written without try/finally so the React Compiler can optimise it.
 */
export default function AuthServicePanel() {
  const [saved, setSaved] = useState(false)
  const [on, setOn] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')

  const apply = (payload) => {
    const value = payload?.use_auth_service === true
    setSaved(value)
    setOn(value)
  }

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    adminApi
      .getAuthServiceSetting({ signal: controller.signal })
      .then((payload) => {
        if (!active) return
        apply(payload)
        setLoading(false)
      })
      .catch((error) => {
        if (!active || error?.name === 'AbortError') return
        setLoadError(error?.message || 'Unable to load the auth service setting.')
        setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [])

  const toggle = (event) => {
    setOn(event.target.checked)
    setSaveError('')
    setSaveMessage('')
  }

  const save = async () => {
    setSaving(true)
    setSaveError('')
    setSaveMessage('')
    const payload = await adminApi
      .updateAuthServiceSetting({ use_auth_service: on })
      .catch((error) => {
        setSaveError(error?.message || 'Unable to save the auth service setting.')
        return null
      })
    setSaving(false)
    if (!payload) return
    apply(payload)
    setSaveMessage(
      payload.use_auth_service === true
        ? 'New auth service is on.'
        : 'New auth service is off.',
    )
  }

  return (
    <Card className="min-w-0">
      <CardHeader>
        <div>
          <h3>Auth service</h3>
          <p className="text-sm text-muted">Where sign-up and login go.</p>
        </div>
        <Icon name="settings" size={20} className="text-muted" />
      </CardHeader>
      <CardBody>
        {loading ? (
          <LoadingBlock label="Loading auth service setting…" />
        ) : loadError ? (
          <Alert variant="danger" title="Unable to load the auth service setting">
            {loadError}
          </Alert>
        ) : (
          <div className="stack-md">
            {saveError && <Alert variant="danger">{saveError}</Alert>}
            {saveMessage && <Alert variant="success">{saveMessage}</Alert>}

            <label className="hackathon-video-toggle">
              <input type="checkbox" checked={on} disabled={saving} onChange={toggle} />
              <span>
                <strong>Use new auth service</strong>
                <small>{on ? 'On.' : 'Off. Sign-up and login work as before.'}</small>
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-muted">
                Changes sign-up and login for everyone. You can turn it off any time.
              </p>
              <Button
                variant="accent"
                loading={saving}
                disabled={on === saved || saving}
                onClick={save}
              >
                Save
              </Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
