import { useState } from 'react'
import { adminApi } from '../../api/admin'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Card, { CardBody, CardHeader } from '../ui/Card'
import Icon from '../ui/Icon'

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
 * Super Admin: the auth service, where every sign-up and login goes.
 *
 * Sync catalog sends every product, university and batch to the auth service.
 *
 * Written without try/finally so the React Compiler can optimise it.
 */
export default function AuthServicePanel() {
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [syncResult, setSyncResult] = useState(null)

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
          <p className="text-sm text-muted">Every sign-up and login goes here.</p>
        </div>
        <Icon name="settings" size={20} className="text-muted" />
      </CardHeader>
      <CardBody>
        <div className="stack-md">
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
      </CardBody>
    </Card>
  )
}
