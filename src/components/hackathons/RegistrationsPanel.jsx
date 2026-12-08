import { useState } from 'react'
import { hackathonsApi } from '../../api/hackathons'
import { useAsync } from '../../hooks/useAsync'
import { invalidateQueries } from '../../lib/queryCache'
import { formatDateTime } from '../../utils/format'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import { Select } from '../ui/Input'
import Modal from '../ui/Modal'
import { LoadingBlock } from '../ui/Spinner'
import { participationErrorCode, participationErrorMessage } from './errorCodes'

const REGISTRATIONS_PAGE_SIZE = 20
const IN_USE_HINT = "Can't remove: student has already joined a team, enrolled or submitted."

/**
 * Admin: students registered for one hackathon, newest first, with campus and
 * batch filters, pages of 20, the total, and Export CSV (same filters).
 * Filter options come from GET registration-settings (NIAT campuses and their
 * batches).
 *
 * Written without try/finally so the React Compiler can optimise it.
 */
export default function RegistrationsPanel({ hackathonId }) {
  const [page, setPage] = useState(1)
  const [campusId, setCampusId] = useState('')
  const [batchId, setBatchId] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  // The row waiting for "Remove <name>'s registration?".
  const [removing, setRemoving] = useState(null)
  const [removingBusy, setRemovingBusy] = useState(false)
  const [removeError, setRemoveError] = useState('')

  const { data: settings } = useAsync(() => hackathonsApi.registrationSettings(hackathonId), {
    key: `registrations:options:${hackathonId}`,
  })
  const campuses = Array.isArray(settings?.universities) ? settings.universities : []
  const batchCampuses = campusId ? campuses.filter((campus) => campus.id === campusId) : campuses

  const filters = { university_id: campusId, batch_id: batchId }
  const { data, loading, error, reload } = useAsync(
    () =>
      hackathonsApi.registrations(hackathonId, {
        page,
        page_size: REGISTRATIONS_PAGE_SIZE,
        ...filters,
      }),
    { key: `registrations:list:${hackathonId}:${page}:${campusId}:${batchId}`, staleTime: 0 },
  )

  const items = Array.isArray(data?.items) ? data.items : []
  const total = Number(data?.total) || 0
  const pageCount = Math.max(1, Math.ceil(total / REGISTRATIONS_PAGE_SIZE))
  const limit = Number.isInteger(data?.max_registrations) ? data.max_registrations : null
  const registeredCount = Number(data?.registered_count) || 0

  const changeCampus = (event) => {
    setCampusId(event.target.value)
    setBatchId('')
    setPage(1)
  }

  const changeBatch = (event) => {
    setBatchId(event.target.value)
    setPage(1)
  }

  const removeRegistration = async () => {
    if (!removing) return
    setRemovingBusy(true)
    setRemoveError('')
    const ok = await hackathonsApi.removeRegistration(hackathonId, removing.user_id).then(
      () => true,
      (err) => {
        setRemoveError(
          participationErrorCode(err) === 'REGISTRATION_IN_USE'
            ? IN_USE_HINT
            : participationErrorMessage(err, 'Could not remove this registration.'),
        )
        return false
      },
    )
    setRemovingBusy(false)
    setRemoving(null)
    if (!ok) return
    // Every cached page and the total change; load this one again.
    invalidateQueries(`registrations:list:${hackathonId}`)
    if (items.length === 1 && page > 1) setPage(page - 1)
    else reload()
  }

  const exportCsv = async () => {
    setExporting(true)
    setExportError('')
    await hackathonsApi.exportRegistrations(hackathonId, filters).catch((err) => {
      setExportError(err?.message || 'Could not export registrations.')
    })
    setExporting(false)
  }

  return (
    <div className="stack-md">
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Select label="Campus" value={campusId} onChange={changeCampus}>
          <option value="">All campuses</option>
          {campuses.map((campus) => (
            <option key={campus.id} value={campus.id}>
              {campus.display_label || campus.name}
            </option>
          ))}
        </Select>
        <Select label="Batch" value={batchId} onChange={changeBatch}>
          <option value="">All batches</option>
          {batchCampuses.map((campus) =>
            campus.batches?.length ? (
              <optgroup key={campus.id} label={campus.display_label || campus.name}>
                {campus.batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {batch.name}
                  </option>
                ))}
              </optgroup>
            ) : null,
          )}
        </Select>
        <Button
          variant="secondary"
          loading={exporting}
          onClick={exportCsv}
          leftIcon={<Icon name="download" size={16} />}
        >
          Export CSV
        </Button>
      </div>

      {exportError && <Alert variant="danger">{exportError}</Alert>}
      {removeError && <Alert variant="danger">{removeError}</Alert>}

      <p className="text-sm text-muted" aria-live="polite">
        {limit ? (
          // Against the limit: every registration, whatever the filters.
          <>
            <strong className="text-ink">
              {registeredCount} / {limit}
            </strong>{' '}
            registered
          </>
        ) : (
          <>
            <strong className="text-ink">{total}</strong> registered
          </>
        )}
      </p>

      {loading && !data ? (
        <LoadingBlock label="Loading registrations…" />
      ) : error ? (
        <Alert variant="danger" title="Unable to load registrations">
          {error.message}
        </Alert>
      ) : items.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Product</th>
                <th>Campus</th>
                <th>Batch</th>
                <th>Registered on</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                // The backend applies the same rule when removing.
                const inUse = item.can_remove === false
                return (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>{item.name || '—'}</td>
                    <td>{item.email || '—'}</td>
                    <td>{item.product_name || '—'}</td>
                    <td>{item.university || '—'}</td>
                    <td>{item.batch_name || '—'}</td>
                    <td>{formatDateTime(item.registered_at)}</td>
                    <td>
                      <span className="inline-flex flex-col items-start gap-1" title={inUse ? IN_USE_HINT : undefined}>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={inUse}
                          aria-label={`Remove ${item.name || item.email || 'student'}'s registration`}
                          onClick={() => {
                            setRemoveError('')
                            setRemoving(item)
                          }}
                        >
                          Remove
                        </Button>
                        {inUse && <span className="max-w-[180px] text-[12px] text-muted">{IN_USE_HINT}</span>}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-drop border border-dashed border-hairline px-4 py-8 text-center text-[14px] text-muted">
          {campusId || batchId
            ? 'No registered students match these filters.'
            : 'No students have registered yet.'}
        </p>
      )}

      {total > REGISTRATIONS_PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={page <= 1 || loading}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            leftIcon={<Icon name="arrowLeft" size={15} />}
          >
            Previous
          </Button>
          <span className="text-sm text-muted">
            Page {page} of {pageCount}
          </span>
          <Button
            variant="ghost"
            size="sm"
            disabled={page >= pageCount || loading}
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            rightIcon={<Icon name="arrowRight" size={15} />}
          >
            Next
          </Button>
        </div>
      )}

      <Modal
        open={removing !== null}
        onClose={() => !removingBusy && setRemoving(null)}
        title={`Remove ${removing?.name || removing?.email || 'this student'}'s registration?`}
        footer={
          <>
            <Button variant="ghost" disabled={removingBusy} onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={removingBusy} onClick={removeRegistration}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          They will need to register again to take part in this hackathon.
        </p>
      </Modal>
    </div>
  )
}
