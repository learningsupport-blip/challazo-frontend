import { useEffect, useState } from 'react'
import { adminApi } from '../../api/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Card, { CardBody, CardHeader } from '../ui/Card'
import Icon from '../ui/Icon'
import { LoadingBlock } from '../ui/Spinner'

/** What the sync-catalog errors mean, in plain words. */
const SYNC_ERRORS = {
  AUTH_SERVICE_NOT_CONFIGURED: 'The auth service is not set up on this server, so nothing was sent.',
  AUTH_SERVICE_SYNC_FAILED: 'The auth service refused the catalog or could not be reached.',
}

function syncErrorMessage(error) {
  const known = SYNC_ERRORS[error?.code]
  if (!known) return error?.message || 'Unable to sync the catalog.'
  // The backend's own reason, when it adds one beyond the code.
  const detail = error?.message && error.message !== error.code ? error.message : ''
  return detail ? `${known} (${detail})` : known
}

/** "1 product", "3 universities". */
function countLabel(value, one, many = `${one}s`) {
  const n = Number(value) || 0
  return `${n} ${n === 1 ? one : many}`
}

/**
 * Super Admin: "Use new auth service". On, student sign-up, login and profile
 * completion go to the new auth service; off, everything works as before.
 * Login still falls back to the existing one, so Super Admin and staff can
 * always sign in and turn it off again.
 *
 * Sync catalog sends every product, university and batch to the auth service,
 * whether the switch is on or off (it is best done before turning it on).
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

  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [syncResult, setSyncResult] = useState(null)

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

  const syncCatalog = async () => {
    setSyncing(true)
    setSyncError('')
    setSyncResult(null)
    const payload = await adminApi.syncAuthServiceCatalog().catch((error) => {
      setSyncError(syncErrorMessage(error))
      return null
    })
    setSyncing(false)
    if (payload) setSyncResult(payload)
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

            <div className="stack-md border-t border-hairline pt-5">
              <div>
                <h4 className="text-[15px] font-semibold text-ink">Sync catalog</h4>
                <p className="mt-1 text-[13px] text-muted">
                  Sends every product, university and batch to the auth service. Single edits are
                  sent on their own; use this the first time, or after a failed send.
                </p>
              </div>

              {syncError && <Alert variant="danger">{syncError}</Alert>}
              {syncResult && (
                <Alert variant="success">
                  Sent {countLabel(syncResult.products, 'product')},{' '}
                  {countLabel(syncResult.universities, 'university', 'universities')} and{' '}
                  {countLabel(syncResult.batches, 'batch', 'batches')} to the auth service.
                </Alert>
              )}

              <div>
                <Button variant="secondary" loading={syncing} disabled={syncing} onClick={syncCatalog}>
                  Sync catalog to auth service
                </Button>
              </div>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
