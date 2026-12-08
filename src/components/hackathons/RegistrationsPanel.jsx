import { useState } from 'react'
import { hackathonsApi } from '../../api/hackathons'
import { useAsync } from '../../hooks/useAsync'
import { formatDateTime } from '../../utils/format'
import Alert from '../ui/Alert'
import Button from '../ui/Button'
import Icon from '../ui/Icon'
import { Select } from '../ui/Input'
import { LoadingBlock } from '../ui/Spinner'

const REGISTRATIONS_PAGE_SIZE = 20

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

  const { data: settings } = useAsync(() => hackathonsApi.registrationSettings(hackathonId), {
    key: `registrations:options:${hackathonId}`,
  })
  const campuses = Array.isArray(settings?.universities) ? settings.universities : []
  const batchCampuses = campusId ? campuses.filter((campus) => campus.id === campusId) : campuses

  const filters = { university_id: campusId, batch_id: batchId }
  const { data, loading, error } = useAsync(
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

  const changeCampus = (event) => {
    setCampusId(event.target.value)
    setBatchId('')
    setPage(1)
  }

  const changeBatch = (event) => {
    setBatchId(event.target.value)
    setPage(1)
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

      <p className="text-sm text-muted" aria-live="polite">
        <strong className="text-ink">{total}</strong> registered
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
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td style={{ fontWeight: 600 }}>{item.name || '—'}</td>
                  <td>{item.email || '—'}</td>
                  <td>{item.product_name || '—'}</td>
                  <td>{item.university || '—'}</td>
                  <td>{item.batch_name || '—'}</td>
                  <td>{formatDateTime(item.registered_at)}</td>
                </tr>
              ))}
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
    </div>
  )
}
