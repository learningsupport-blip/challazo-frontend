import { useMemo, useState } from 'react'
import { resourcesApi } from '../../api/resources'
import { useAsync } from '../../hooks/useAsync'
import { formatDateTime } from '../../utils/format'
import { resourceTopicLabel } from '../../utils/resourceTopics'
import { WRAP_APP } from '../../components/drop/theme'
import ResourceFormModal from '../../components/resources/ResourceFormModal'
import VideoPlayerModal from '../../components/resources/VideoPlayerModal'
import Alert from '../../components/ui/Alert'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Card, { CardBody } from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import Icon from '../../components/ui/Icon'
import Input from '../../components/ui/Input'
import Modal from '../../components/ui/Modal'
import { LoadingBlock } from '../../components/ui/Spinner'

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0)

/** Super Admin: add, edit, delete, reorder and hide the Resources videos. */
export default function ResourcesPage() {
  const { data, loading, error, reload, setData } = useAsync((options) =>
    resourcesApi.adminList(options),
  )
  const topics = useAsync((options) => resourcesApi.topics(options))
  const progress = useAsync((options) => resourcesApi.progress(options))

  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [previewing, setPreviewing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [actionError, setActionError] = useState('')

  const ordered = useMemo(() => [...(data || [])].sort(byOrder), [data])
  const searching = query.trim() !== ''
  const resources = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return ordered
    return ordered.filter(
      (item) =>
        item.title?.toLowerCase().includes(needle) ||
        item.description?.toLowerCase().includes(needle) ||
        resourceTopicLabel(item).toLowerCase().includes(needle),
    )
  }, [ordered, query])

  const counts = useMemo(() => {
    const map = new Map()
    for (const row of Array.isArray(progress.data) ? progress.data : []) map.set(row.resource_id, row)
    return map
  }, [progress.data])

  const save = async (payload) => {
    if (editing?.id) {
      const saved = await resourcesApi.update(editing.id, payload)
      setData((current) => current.map((item) => (item.id === saved.id ? saved : item)))
    } else {
      const saved = await resourcesApi.create(payload)
      setData((current) => [...(current || []), saved])
    }
    setEditing(null)
  }

  const toggleHidden = async (resource) => {
    setActionError('')
    setBusyId(resource.id)
    try {
      const saved = await resourcesApi.update(resource.id, { is_hidden: !resource.is_hidden })
      setData((current) => current.map((item) => (item.id === saved.id ? saved : item)))
    } catch (toggleError) {
      setActionError(toggleError.message || 'Unable to change this resource.')
    } finally {
      setBusyId(null)
    }
  }

  /**
   * Swap a resource with its neighbour and save the whole new order. The
   * backend needs every resource id exactly once, and answers with the list
   * in its saved order.
   */
  const move = async (index, step) => {
    const target = index + step
    if (target < 0 || target >= ordered.length) return
    const next = [...ordered]
    ;[next[index], next[target]] = [next[target], next[index]]
    const renumbered = next.map((item, position) => ({ ...item, order: position + 1 }))
    const previous = data
    setActionError('')
    setBusyId(ordered[index].id)
    setData(renumbered)
    try {
      const saved = await resourcesApi.reorder(renumbered.map((item) => item.id))
      if (Array.isArray(saved)) setData(saved)
    } catch (moveError) {
      setData(previous)
      if (moveError.status === 400) {
        // Someone else added or deleted a resource since this list loaded.
        setActionError('The list changed since you opened it. It has been reloaded, so try again.')
        reload()
      } else {
        setActionError(moveError.message || 'Unable to save the new order.')
      }
    } finally {
      setBusyId(null)
    }
  }

  const remove = async () => {
    if (!deleting) return
    setDeleteError('')
    setDeleteBusy(true)
    try {
      await resourcesApi.remove(deleting.id)
      setData((current) => current.filter((item) => item.id !== deleting.id))
      setDeleting(null)
    } catch (removeError) {
      setDeleteError(removeError.message || 'Unable to delete this resource.')
    } finally {
      setDeleteBusy(false)
    }
  }

  const addButton = (
    <Button variant="accent" leftIcon={<Icon name="plus" size={18} />} onClick={() => setEditing({})}>
      Add resource
    </Button>
  )

  return (
    <div className={`${WRAP_APP} py-7 md:py-10 requirements-page`}>
      <section className="requirements-hero">
        <div>
          <div className="eyebrow">Student learning</div>
          <h1>Resources</h1>
          <p>Short hackathon-skill videos every student can watch from their sidebar.</p>
        </div>
        {addButton}
      </section>

      {error && (
        <Alert variant="danger" title="Unable to load resources">
          {error.message}
          <div className="alert-action"><Button size="sm" variant="ghost" onClick={reload}>Try again</Button></div>
        </Alert>
      )}
      {actionError && <Alert variant="danger">{actionError}</Alert>}

      <div className="requirements-toolbar">
        <div>
          <h2>Videos</h2>
          <p>
            {data?.length || 0} {data?.length === 1 ? 'resource' : 'resources'}
            {searching ? ' · clear the search to reorder' : ''}
          </p>
        </div>
        <div className="requirements-search">
          <Icon name="search" size={17} />
          <Input
            aria-label="Search resources"
            placeholder="Search resources"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      {loading && !data ? (
        <LoadingBlock label="Loading resources…" />
      ) : resources.length ? (
        <div className="requirements-grid">
          {resources.map((resource) => {
            const index = ordered.indexOf(resource)
            const count = counts.get(resource.id)
            const busy = busyId !== null
            return (
              <Card
                className={`requirement-list-card resource-card${resource.is_hidden ? ' resource-card--hidden' : ''}`}
                key={resource.id}
              >
                <CardBody>
                  <div className="requirement-list-card__top">
                    <span><Icon name="video" size={21} /></span>
                    <div className="requirement-list-card__actions">
                      {!searching && (
                        <>
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={busy || index === 0}
                            onClick={() => move(index, -1)}
                            aria-label={`Move ${resource.title} up`}
                          >
                            <Icon name="arrowUp" size={17} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            disabled={busy || index === ordered.length - 1}
                            onClick={() => move(index, 1)}
                            aria-label={`Move ${resource.title} down`}
                          >
                            <Icon name="arrowDown" size={17} />
                          </button>
                        </>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<Icon name="edit" size={15} />}
                        onClick={() => setEditing(resource)}
                        aria-label={`Edit ${resource.title}`}
                      >
                        Edit
                      </Button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        onClick={() => {
                          setDeleteError('')
                          setDeleting(resource)
                        }}
                        aria-label={`Delete ${resource.title}`}
                      >
                        <Icon name="trash" size={17} />
                      </button>
                    </div>
                  </div>
                  <h3>{resource.title}</h3>
                  <div className="resource-card__tags">
                    <Badge variant="brand">{resourceTopicLabel(resource)}</Badge>
                    {resource.is_hidden && <Badge variant="warning" dot>Hidden</Badge>}
                  </div>
                  <p className="requirement-list-card__description">
                    {resource.description || 'No description provided.'}
                  </p>
                  <Button
                    className="resource-card__link"
                    variant="ghost"
                    size="sm"
                    leftIcon={<Icon name="play" size={15} />}
                    onClick={() => setPreviewing(resource)}
                    aria-label={`Preview ${resource.title}`}
                  >
                    Preview video
                  </Button>
                  <div className="requirement-list-card__footer">
                    <span>
                      Opened <strong>{count?.opened_count ?? 0}</strong> · Done{' '}
                      <strong>{count?.completed_count ?? 0}</strong>
                    </span>
                    <span>Updated {formatDateTime(resource.updated_at)}</span>
                  </div>
                  <Button
                    variant="secondary"
                    block
                    disabled={busy}
                    leftIcon={<Icon name={resource.is_hidden ? 'eye' : 'eyeOff'} size={17} />}
                    onClick={() => toggleHidden(resource)}
                  >
                    {resource.is_hidden ? 'Show to students' : 'Hide from students'}
                  </Button>
                </CardBody>
              </Card>
            )
          })}
        </div>
      ) : !error ? (
        <Card>
          <CardBody>
            <EmptyState
              icon="video"
              title={searching ? 'No matching resources' : 'No resources yet'}
              description={
                searching
                  ? 'Try a different search term.'
                  : 'Upload a short video for students to watch.'
              }
              action={searching ? undefined : addButton}
            />
          </CardBody>
        </Card>
      ) : null}

      {editing && (
        <ResourceFormModal
          resource={editing.id ? editing : null}
          topics={Array.isArray(topics.data) ? topics.data : null}
          topicsError={topics.error}
          onReloadTopics={topics.reload}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}

      <VideoPlayerModal resource={previewing} onClose={() => setPreviewing(null)} onReload={reload} />

      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete resource"
        footer={
          <>
            <Button variant="ghost" disabled={deleteBusy} onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" loading={deleteBusy} onClick={remove}>
              Delete resource
            </Button>
          </>
        }
      >
        <div className="stack-md">
          {deleteError && <Alert variant="danger">{deleteError}</Alert>}
          <p>
            Delete <strong>{deleting?.title}</strong>? Students will no longer see it.
          </p>
        </div>
      </Modal>
    </div>
  )
}
