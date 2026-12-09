import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAsync } from '../../hooks/useAsync'
import { evaluationApi } from '../../api/evaluation'
import { hackathonsApi } from '../../api/hackathons'
import { queryKeys } from '../../lib/queryKeys'
import { formatScore } from '../../utils/format'
import { WRAP_APP } from '../../components/drop/theme'
import PageHeader from '../../components/layout/PageHeader'
import Button from '../../components/ui/Button'
import Icon from '../../components/ui/Icon'
import Card, { CardBody } from '../../components/ui/Card'
import StudentHackathonCard from '../../components/hackathons/StudentHackathonCard'
import StatCard from '../../components/ui/StatCard'
import EmptyState from '../../components/ui/EmptyState'
import SessionTable from '../../components/evaluation/SessionTable'
import Alert from '../../components/ui/Alert'
import { LoadingBlock } from '../../components/ui/Spinner'

export default function StudentDashboard() {
  const { data, loading, error, reload } = useAsync(
    (opts) => evaluationApi.listSubmissions(opts),
    { key: queryKeys.submissionsMine, staleTime: 30_000 },
  )
  const { data: hackathons, reload: reloadHackathons } = useAsync(
    (opts) => hackathonsApi.list(opts),
    { key: queryKeys.hackathons, staleTime: 60_000 },
  )
  const sessions = useMemo(() => data || [], [data])

  const stats = useMemo(() => {
    const total = sessions.length
    const published = sessions.filter((s) => s.report_published)
    const pending = sessions.filter((s) => !s.report_published).length
    const scored = published.filter((s) => s.overall_score != null)
    const avg = scored.length
      ? scored.reduce((sum, s) => sum + Number(s.overall_score), 0) / scored.length
      : null
    return { total, published: published.length, pending, avg }
  }, [sessions])

  return (
    <div className={`${WRAP_APP} py-7 md:py-10`}>
      <PageHeader
        title="Your submissions"
        description="Submit demo videos and view reports after they are published."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => reload({ force: true })}
              loading={loading && !data}
              leftIcon={<Icon name="refresh" size={18} />}
            >
              Refresh
            </Button>
            <Button as={Link} to="/student/submission" variant="accent" leftIcon={<Icon name="upload" size={18} />}>
              New submission
            </Button>
          </>
        }
      />

      {error && (
        <div style={{ marginBottom: 24 }}>
          <Alert variant="danger" title="Unable to load submissions">
            {error.message}
          </Alert>
        </div>
      )}

      <div className="grid grid-4" style={{ marginBottom: 28 }}>
        <StatCard icon="video" value={stats.total} label="Total submissions" />
        <StatCard icon="clock" value={stats.pending} label="Results pending" />
        <StatCard icon="checkCircle" value={stats.published} label="Reports published" />
        <StatCard icon="trophy" value={stats.avg != null ? formatScore(stats.avg) : '—'} label="Published average" />
      </div>

      {!!hackathons?.length && (
        <section className="mb-9" aria-labelledby="released-hackathons-title">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="released-hackathons-title" className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
                Released hackathons
              </h2>
              <p className="mt-1 text-[13.5px] text-muted">
                Hackathons open to you. Pick one and its theme when you create a submission.
              </p>
            </div>
            <Button
              as={Link}
              to="/hackathons"
              variant="ghost"
              size="sm"
              rightIcon={<Icon name="arrowRight" size={15} />}
            >
              View all hackathons
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {hackathons.map((hackathon) => (
              <StudentHackathonCard
                key={hackathon.id}
                hackathon={hackathon}
                onRegistrationFull={() => reloadHackathons({ force: true })}
              />
            ))}
          </div>
        </section>
      )}

      <div className="row-between" style={{ marginBottom: 14 }}>
        <h3>Recent submissions</h3>
      </div>
      {loading && !data ? (
        <LoadingBlock label="Loading submissions…" />
      ) : sessions.length ? (
        <SessionTable
          sessions={sessions}
          detailPath={(s) => `/student/submissions/${s.id}`}
          actionLabel="View video"
          publicationGated
        />
      ) : (
        <Card>
          <CardBody>
            <EmptyState
              icon="upload"
              title="No submissions yet"
              description="Upload your first hackathon demo video to get an AI evaluation."
              action={
                <Button as={Link} to="/student/submission" variant="accent" leftIcon={<Icon name="upload" size={18} />}>
                  New submission
                </Button>
              }
            />
          </CardBody>
        </Card>
      )}
    </div>
  )
}
