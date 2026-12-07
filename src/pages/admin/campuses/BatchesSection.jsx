import { useState } from 'react'
import { authErrorCode } from '../../../api/authErrors'
import { batchesApi, universitiesApi } from '../../../api/universities'
import { useAsync } from '../../../hooks/useAsync'
import { invalidateQueries } from '../../../lib/queryCache'
import { queryKeys } from '../../../lib/queryKeys'
import Alert from '../../../components/ui/Alert'
import Button from '../../../components/ui/Button'
import Card, { CardBody } from '../../../components/ui/Card'
import EmptyState from '../../../components/ui/EmptyState'
import Icon from '../../../components/ui/Icon'
import Input, { Select } from '../../../components/ui/Input'
import Modal from '../../../components/ui/Modal'
import { LoadingBlock } from '../../../components/ui/Spinner'
import { matchesSearch } from './matchesSearch'
import SearchBox from './SearchBox'
import { formatCount } from '../../../utils/format'
import { MAX_STUDENT_COUNT, parseStudentCount } from '../../../utils/validators'

const countText = (value) => (value === null || value === undefined ? '' : String(value))

const universityLabel = (university) =>
  university?.display_label || university?.name || 'This university'

/**
 * Batches of every university in one table, with a search over batch and
 * university names.
 *
 * The API only lists batches per university, so this reads each campus's list
 * side by side and joins them in campus order. The result is cached under its
 * own key (the campus ids) and tagged with that key, so rows for an older
 * campus list are never shown. Every write drops all batch caches, including
 * the per-campus lists the profile form reads, so a new batch is offered to
 * students straight away.
 *
 * Written without try/finally so the React Compiler can memoise the table.
 */
export default function BatchesSection() {
  const {
    data: universityData,
    loading: universitiesLoading,
    error: universitiesError,
  } = useAsync((options) => universitiesApi.list(options), {
    key: queryKeys.universities,
    staleTime: 30_000,
  })
  const universities = Array.isArray(universityData) ? universityData : []
  const byId = new Map(universities.map((entry) => [String(entry.id), entry]))

  const targets = universities
  const listKey = universityData
    ? `batches:campus-page:${targets.map((u) => u.id).join(',')}`
    : null

  const { data, loading, error, reload } = useAsync(
    () =>
      Promise.all(
        targets.map((university) =>
          batchesApi
            .list(university.id)
            .then((batches) => (Array.isArray(batches) ? batches : []).map((batch) => ({
              ...batch,
              university_id: batch.university_id || university.id,
            }))),
        ),
      ).then((lists) => ({ key: listKey, batches: lists.flat() })),
    { key: listKey, enabled: !!listKey && targets.length > 0, staleTime: 30_000 },
  )
  const current = !!listKey && data?.key === listKey
  const batches = current && Array.isArray(data.batches) ? data.batches : []
  const batchesError = listKey && (current || !loading) ? error : null
  const batchesLoading =
    (universitiesLoading && !universityData) ||
    (targets.length > 0 && !batchesError && (!current || (loading && !data)))

  const [query, setQuery] = useState('')
  // '' = all universities.
  const [universityFilter, setUniversityFilter] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ university_id: '', name: '', strength: '' })
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)

  const openCreate = () => {
    setEditing({})
    // Adding while filtered: start on that university.
    setForm({ university_id: filterId, name: '', strength: '' })
    setFormError('')
  }

  const openEdit = (batch) => {
    setEditing(batch)
    setForm({
      university_id: String(batch.university_id),
      name: batch.name || '',
      // Null on batches saved before headcounts existed.
      strength: countText(batch.total_students),
    })
    setFormError('')
  }

  const refresh = () => {
    invalidateQueries('batches')
    reload({ force: true })
  }

  const save = async () => {
    const universityId = form.university_id
    const trimmed = form.name.trim()
    if (!universityId) {
      setFormError('Select a university.')
      return
    }
    if (!trimmed) {
      setFormError('Batch name is required.')
      return
    }

    // An older batch with no count yet can still be renamed with this blank;
    // a new batch, or one that already has a count, needs a valid number.
    const strengthText = form.strength.trim()
    const keepsBlank = !!editing?.id && !strengthText && editing.total_students == null
    const totalStudents = parseStudentCount(strengthText)
    if (!keepsBlank && totalStudents === null) {
      setFormError(
        `Number of students must be a whole number from 1 to ${formatCount(MAX_STUDENT_COUNT)}.`,
      )
      return
    }

    setSaving(true)
    setFormError('')

    // Edits send the strength only when it changed.
    const payload = { name: trimmed }
    if (totalStudents !== null && (!editing?.id || totalStudents !== editing.total_students)) {
      payload.total_students = totalStudents
    }
    const saved = await (editing?.id
      ? batchesApi.update(universityId, editing.id, payload)
      : batchesApi.create(universityId, payload)
    ).catch((err) => {
      setFormError(
        authErrorCode(err) === 'BATCH_EXISTS'
          ? `${universityLabel(byId.get(universityId))} already has a batch named “${trimmed}”.`
          : err?.message || 'Unable to save this batch.',
      )
      return null
    })

    setSaving(false)
    if (!saved) return

    setEditing(null)
    refresh()
  }

  const remove = async () => {
    if (!deleting) return
    setSaving(true)
    setFormError('')

    const done = await batchesApi.delete(deleting.university_id, deleting.id).then(
      () => true,
      (err) => {
        setFormError(err?.message || 'Unable to delete this batch.')
        return false
      },
    )

    setSaving(false)
    if (!done) return

    setDeleting(null)
    refresh()
  }

  const addButton = (
    <Button
      variant="accent"
      onClick={openCreate}
      disabled={!universities.length}
      leftIcon={<Icon name="plus" size={17} />}
    >
      Add batch
    </Button>
  )

  const campusOf = (batch) => {
    const university = byId.get(String(batch.university_id))
    return university ? universityLabel(university) : batch.university_name || '—'
  }

  // A university since deleted counts as "all".
  const filterId = byId.has(universityFilter) ? universityFilter : ''
  const shown = batches.filter(
    (batch) =>
      (!filterId || String(batch.university_id) === filterId) &&
      matchesSearch(query, batch.name, campusOf(batch)),
  )

  return (
    <section aria-label="Batches">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchBox
          label="Search batches"
          value={query}
          onChange={setQuery}
          filter={{
            label: 'Filter by university',
            value: filterId,
            onChange: setUniversityFilter,
            options: [
              { value: '', label: 'All universities' },
              ...universities.map((entry) => ({
                value: String(entry.id),
                label: universityLabel(entry),
              })),
            ],
          }}
        />
        {addButton}
      </div>

      {universitiesError && (
        <div className="mb-6">
          <Alert variant="danger" title="Unable to load universities">
            {universitiesError.message}
          </Alert>
        </div>
      )}

      {!universitiesLoading && !universitiesError && !universities.length ? (
        <Card>
          <CardBody>
            <EmptyState
              icon="university"
              title="No universities yet"
              description="Add a university before creating batches."
            />
          </CardBody>
        </Card>
      ) : batchesError ? (
        <Alert variant="danger" title="Unable to load batches">
          {batchesError.message}
        </Alert>
      ) : batchesLoading ? (
        <LoadingBlock label="Loading batches…" />
      ) : batches.length && !shown.length ? (
        <Card>
          <CardBody>
            <EmptyState
              icon="search"
              title="No matching batches"
              description={
                query.trim()
                  ? `No batch or university matches “${query.trim()}”.`
                  : `${universityLabel(byId.get(filterId))} has no batches yet.`
              }
            />
          </CardBody>
        </Card>
      ) : batches.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>University</th>
                <th>Batch</th>
                <th>Number of students</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((batch) => (
                <tr key={batch.id}>
                  <td>{campusOf(batch)}</td>
                  <td style={{ fontWeight: 600 }}>{batch.name}</td>
                  <td>{formatCount(batch.total_students)}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => openEdit(batch)}
                        aria-label={`Edit ${batch.name}`}
                      >
                        <Icon name="edit" size={17} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        onClick={() => {
                          setFormError('')
                          setDeleting(batch)
                        }}
                        aria-label={`Delete ${batch.name}`}
                      >
                        <Icon name="trash" size={17} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Card>
          <CardBody>
            <EmptyState
              icon="calendar"
              title="No batches yet"
              description="Add a batch so students can pick it when they register."
              action={addButton}
            />
          </CardBody>
        </Card>
      )}

      <Modal
        open={!!editing}
        onClose={() => !saving && setEditing(null)}
        title={editing?.id ? 'Edit batch' : 'Add batch'}
        footer={
          <>
            <Button variant="ghost" disabled={saving} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="accent" loading={saving} onClick={save}>
              {editing?.id ? 'Save changes' : 'Add batch'}
            </Button>
          </>
        }
      >
        <div className="stack-md">
          {formError && <Alert variant="danger">{formError}</Alert>}
          <Select
            label="Select university"
            required
            value={form.university_id}
            onChange={(event) =>
              setForm((current) => ({ ...current, university_id: event.target.value }))
            }
            // A batch cannot move to another university.
            disabled={!!editing?.id}
            hint={editing?.id ? 'A batch stays on its university.' : undefined}
          >
            <option value="" disabled>
              Select university
            </option>
            {universities.map((entry) => (
              <option key={entry.id} value={String(entry.id)}>
                {universityLabel(entry)}
              </option>
            ))}
          </Select>
          <Input
            label="Batch name"
            required
            maxLength={100}
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            hint="Must be unique within this university, e.g. 2024-2028."
            placeholder="2024-2028"
          />
          <Input
            label="Number of students"
            required={!editing?.id || editing.total_students != null}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_STUDENT_COUNT}
            step={1}
            value={form.strength}
            onChange={(event) =>
              setForm((current) => ({ ...current, strength: event.target.value }))
            }
            hint="Batch strength: students in this batch."
            placeholder="36"
          />
        </div>
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => !saving && setDeleting(null)}
        title="Delete batch"
        footer={
          <>
            <Button variant="ghost" disabled={saving} onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={remove}>
              Delete batch
            </Button>
          </>
        }
      >
        <div className="stack-md">
          {formError && <Alert variant="danger">{formError}</Alert>}
          <p>
            Delete <strong>{deleting?.name}</strong> from{' '}
            <strong>{deleting ? campusOf(deleting) : ''}</strong>? Students can no longer register
            under this batch. Students already registered keep it on their profile.
          </p>
        </div>
      </Modal>
    </section>
  )
}
