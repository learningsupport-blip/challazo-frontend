import { useMemo, useState } from 'react'
import { resourcesApi } from '../../api/resources'
import { useAsync } from '../../hooks/useAsync'
import { resourceTopicLabel } from '../../utils/resourceTopics'
import { WRAP_APP } from '../../components/drop/theme'
import PageHeader from '../../components/layout/PageHeader'
import VideoPlayerModal from '../../components/resources/VideoPlayerModal'
import Alert from '../../components/ui/Alert'
import Badge from '../../components/ui/Badge'
import Button from '../../components/ui/Button'
import Card, { CardBody } from '../../components/ui/Card'
import EmptyState from '../../components/ui/EmptyState'
import Icon from '../../components/ui/Icon'
import { LoadingBlock } from '../../components/ui/Spinner'

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0)

/** Student: the Resources videos, with "opened" / "done" progress. */
export default function StudentResourcesPage() {
  const { data, loading, error, reload, setData } = useAsync((options) => resourcesApi.list(options))
  const [playing, setPlaying] = useState(null)
  const [savingId, setSavingId] = useState(null)
  const [saveError, setSaveError] = useState('')

  const resources = useMemo(() => [...(data || [])].sort(byOrder), [data])
  const done = resources.filter((item) => item.status === 'completed').length

  const setStatus = (id, status) =>
    setData((current) => current.map((item) => (item.id === id ? { ...item, status } : item)))

  /** The first press of play on a new video saves "opened". */
  const markOpened = (resource) => {
    if (resource.status !== 'not_started') return
    // Progress only: the video plays even if this is not saved.
    resourcesApi.setProgress(resource.id, 'opened').then(
      (saved) => setStatus(resource.id, saved?.status || 'opened'),
      () => {},
    )
  }

  const markDone = async (resource) => {
    setSaveError('')
    setSavingId(resource.id)
    try {
      const saved = await resourcesApi.setProgress(resource.id, 'completed')
      setStatus(resource.id, saved?.status || 'completed')
    } catch (markError) {
      if (markError.status === 404) {
        // Hidden or deleted since the list loaded.
        setSaveError('This video is no longer available.')
        reload()
      } else {
        setSaveError(markError.message || 'Unable to save your progress. Try again.')
      }
    } finally {
      setSavingId(null)
    }
  }

  return (
    <div className={`${WRAP_APP} py-7 md:py-10`}>
      <PageHeader
        title="Resources"
        description="Short videos on the skills you need at every step of a hackathon."
      />

      {error && (
        <div className="mb-6">
          <Alert variant="danger" title="Unable to load resources">
            {error.message}
            <div className="alert-action"><Button size="sm" variant="ghost" onClick={reload}>Try again</Button></div>
          </Alert>
        </div>
      )}
      {saveError && <div className="mb-6"><Alert variant="danger">{saveError}</Alert></div>}

      {loading && !data ? (
        <LoadingBlock label="Loading resources…" />
      ) : resources.length ? (
        <>
          <div className="resource-progress" aria-live="polite">
            <strong>{done} of {resources.length} done</strong>
            <div
              className="resource-progress__bar"
              role="progressbar"
              aria-label="Videos done"
              aria-valuemin={0}
              aria-valuemax={resources.length}
              aria-valuenow={done}
            >
              <span style={{ width: `${(done / resources.length) * 100}%` }} />
            </div>
          </div>
          <div className="resource-grid">
            {resources.map((resource) => {
              const playable = Boolean(resource.video_play_url)
              const completed = resource.status === 'completed'
              return (
                <Card className="resource-card" key={resource.id} data-testid="resource-card">
                  <CardBody>
                    <div className="resource-card__tags">
                      <Badge variant="brand">{resourceTopicLabel(resource)}</Badge>
                      {completed && (
                        <Badge variant="success">
                          <Icon name="check" size={13} /> Done
                        </Badge>
                      )}
                    </div>
                    <h3>{resource.title}</h3>
                    {resource.description && (
                      <p className="resource-card__description">{resource.description}</p>
                    )}
                    {!playable && (
                      <p className="resource-card__broken">This video isn&apos;t available right now.</p>
                    )}
                    <div className="resource-card__actions">
                      <Button
                        variant="accent"
                        disabled={!playable}
                        leftIcon={<Icon name="play" size={16} />}
                        onClick={() => setPlaying(resource)}
                        aria-label={`Watch ${resource.title}`}
                      >
                        Watch
                      </Button>
                      {!completed && (
                        <Button
                          variant="secondary"
                          loading={savingId === resource.id}
                          disabled={savingId !== null}
                          leftIcon={<Icon name="check" size={16} />}
                          onClick={() => markDone(resource)}
                          aria-label={`Mark ${resource.title} as done`}
                        >
                          Mark as done
                        </Button>
                      )}
                    </div>
                  </CardBody>
                </Card>
              )
            })}
          </div>
        </>
      ) : !error ? (
        <Card>
          <CardBody>
            <EmptyState
              icon="video"
              title="No resources yet"
              description="Check back soon for short videos to help you in your hackathon."
            />
          </CardBody>
        </Card>
      ) : null}

      <VideoPlayerModal
        resource={playing}
        onClose={() => setPlaying(null)}
        onPlay={markOpened}
        onReload={reload}
      />
    </div>
  )
}
