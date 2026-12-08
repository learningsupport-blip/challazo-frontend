import { Link, useLocation, useParams } from 'react-router-dom'
import { hackathonsApi } from '../../api/hackathons'
import { useAsync } from '../../hooks/useAsync'
import { useAuth } from '../../hooks/useAuth'
import { ROLES } from '../../utils/constants'
import { formatDate } from '../../utils/format'
import { WRAP_APP } from '../../components/drop/theme'
import PageHeader from '../../components/layout/PageHeader'
import BulkApprovePanel from '../../components/hackathons/BulkApprovePanel'
import HackathonVisibilityPanel from '../../components/hackathons/HackathonVisibilityPanel'
import ManageEvaluatorsPanel from '../../components/hackathons/ManageEvaluatorsPanel'
import RegistrationSettingsPanel from '../../components/hackathons/RegistrationSettingsPanel'
import ReportPublishingPanel from '../../components/hackathons/ReportPublishingPanel'
import SubmissionLimitPanel from '../../components/hackathons/SubmissionLimitPanel'
import VideoAnalysisPromptsPanel from '../../components/hackathons/VideoAnalysisPromptsPanel'
import Accordion from '../../components/ui/Accordion'
import Alert from '../../components/ui/Alert'
import Button from '../../components/ui/Button'
import Icon from '../../components/ui/Icon'
import { LoadingBlock } from '../../components/ui/Spinner'
import { useAdminPath } from '../../hooks/useAdminPath'

/**
 * Per-hackathon settings. Admin only — the route sits behind the admin guard,
 * and so do the endpoints behind each section.
 *
 * Sections open on demand so the page itself stays one request: the prompts
 * below are only fetched once an admin actually opens them. The remaining
 * hackathon-level switches (publishing and the rest) still belong here.
 */
export default function HackathonSettingsPage() {
  const toAdminPath = useAdminPath()
  const { user } = useAuth()
  const { hackathonId } = useParams()
  // Set by the create wizard when publish worked but registration did not save.
  const location = useLocation()
  const registrationNotSaved = location.state?.registrationNotSaved === true
  const registrationError = location.state?.registrationError || ''
  const { data: hackathon, loading, error } = useAsync(() => hackathonsApi.get(hackathonId))

  if (loading) {
    return (
      <div className={`${WRAP_APP} py-7 md:py-10`}>
        <LoadingBlock label="Loading hackathon settings…" />
      </div>
    )
  }

  if (error || !hackathon) {
    return (
      <div className={`${WRAP_APP} py-7 md:py-10`}>
        <Alert variant="danger" title="Unable to load hackathon">
          {error?.message || 'Hackathon not found.'}
        </Alert>
        <div className="mt-5">
          <Button as={Link} to="/hackathons" variant="secondary" leftIcon={<Icon name="arrowLeft" size={17} />}>
            All hackathons
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className={`${WRAP_APP} py-7 md:py-10`}>
      <PageHeader
        title={hackathon.name}
        description={`${formatDate(hackathon.start_date)} – ${formatDate(hackathon.end_date)}`}
        actions={
          <>
            <Button
              as={Link}
              to={toAdminPath(`/admin/hackathons/${hackathonId}/edit`)}
              variant="secondary"
              leftIcon={<Icon name="edit" size={17} />}
            >
              Edit hackathon
            </Button>
            <Button
              as={Link}
              to={`/hackathons/${hackathonId}`}
              variant="ghost"
              leftIcon={<Icon name="arrowLeft" size={17} />}
            >
              Back to hackathon
            </Button>
          </>
        }
      />

      <section className="flex flex-col gap-4">
        <Accordion
          icon="university"
          title="Hackathon visibility"
          description="Choose which universities and batches see this hackathon on their dashboard."
          lazy
        >
          <HackathonVisibilityPanel key={`visibility-${hackathonId}`} hackathonId={hackathonId} />
        </Accordion>

        <Accordion
          icon="users"
          title="Registration"
          description="Whether students must register, and which products, campuses and batches can."
          lazy
          defaultOpen={registrationNotSaved}
        >
          {registrationNotSaved && (
            <div className="mb-4">
              <Alert variant="warning" title="Registration settings weren't saved">
                The hackathon was created, but its registration settings could not be saved.
                {registrationError ? ` ${registrationError}` : ''} Set them again here.
              </Alert>
            </div>
          )}
          <RegistrationSettingsPanel key={`registration-${hackathonId}`} hackathonId={hackathonId} />
        </Accordion>

        <Accordion
          icon="upload"
          title="Submissions"
          description="How many times a student or team may submit for a round."
          lazy
        >
          <SubmissionLimitPanel key={`limit-${hackathonId}`} hackathonId={hackathonId} />
        </Accordion>

        <Accordion
          icon="eye"
          title="Report publishing"
          description="Approving records your decision. Publishing is what students can see."
          lazy
        >
          <ReportPublishingPanel key={hackathonId} hackathonId={hackathonId} />
        </Accordion>

        {/* Shared page; bulk approval is Super Admin only (the API agrees). */}
        {user?.role === ROLES.SUPER_ADMIN ? (
          <Accordion
            icon="shield"
            title="Approve evaluations"
            description="Approve every evaluation an evaluator has submitted, so those scores count on the leaderboard."
            lazy
          >
            <BulkApprovePanel key={`approve-${hackathonId}`} hackathonId={hackathonId} />
          </Accordion>
        ) : null}

        <Accordion
          icon="users"
          title="Manage Evaluators"
          description="Choose which approved evaluators can be assigned to submissions for this hackathon."
          lazy
        >
          <ManageEvaluatorsPanel key={`evaluators-${hackathonId}`} hackathonId={hackathonId} />
        </Accordion>

        <Accordion
          icon="sparkles"
          title="Video Analysis Prompt"
          description="The templates used to analyse this hackathon's submissions."
          lazy
        >
          {/* Keyed by hackathon so opening a different one starts from its own
              prompts rather than the previous hackathon's drafts. */}
          <VideoAnalysisPromptsPanel key={hackathonId} hackathonId={hackathonId} />
        </Accordion>
      </section>
    </div>
  )
}
