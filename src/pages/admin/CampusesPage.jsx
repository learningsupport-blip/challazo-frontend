import { useSearchParams } from 'react-router-dom'
import { WRAP_APP } from '../../components/drop/theme'
import PageHeader from '../../components/layout/PageHeader'
import { useAuth } from '../../hooks/useAuth'
import { hasPermission, PERMISSIONS } from '../../utils/access'
import BatchesSection from './campuses/BatchesSection'
import UniversitiesSection from './campuses/UniversitiesSection'

const TABS = [
  { key: 'universities', label: 'Universities', permission: PERMISSIONS.UNIVERSITY_MANAGEMENT },
  { key: 'batches', label: 'Batches', permission: PERMISSIONS.BATCH_MANAGEMENT },
]

/**
 * NIAT Campus Management: universities and their batches on one page, one tab
 * each. A tab needs its own permission, the same keys the API checks, so a
 * custom role with only one of them sees only that tab. The open tab and the
 * batch filter live in the URL (`?tab=batches&university=…`), so a refresh or
 * a link from the old pages lands in the same place.
 */
export default function CampusesPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const tabs = TABS.filter((tab) => hasPermission(user, tab.permission))
  const requested = searchParams.get('tab')
  const active = tabs.find((tab) => tab.key === requested) || tabs[0]
  const universityFilter = searchParams.get('university') || ''

  const setParams = (next) => {
    const params = {}
    if (next.tab && next.tab !== tabs[0]?.key) params.tab = next.tab
    if (next.tab === 'batches' && next.university) params.university = next.university
    setSearchParams(params, { replace: true })
  }

  return (
    <div className={`${WRAP_APP} py-7 md:py-10`}>
      <PageHeader
        title="NIAT Campus Management"
        description="Universities and batches students choose from."
      />

      {tabs.length > 1 && (
        <div
          className="drop-no-scrollbar -mx-5 mb-6 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0"
          role="tablist"
          aria-label="NIAT Campus Management sections"
        >
          {tabs.map((tab) => {
            const selected = tab.key === active?.key
            return (
              <button
                type="button"
                key={tab.key}
                role="tab"
                id={`campus-tab-${tab.key}`}
                aria-selected={selected}
                aria-controls={`campus-panel-${tab.key}`}
                className={[
                  'shrink-0 rounded-full border px-4 py-[9px] text-sm whitespace-nowrap transition-colors',
                  selected
                    ? 'border-muted/50 bg-raised text-ink'
                    : 'border-hairline text-muted hover:border-muted/50 hover:text-ink',
                ].join(' ')}
                onClick={() => setParams({ tab: tab.key, university: universityFilter })}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      )}

      {active && (
        <div
          role={tabs.length > 1 ? 'tabpanel' : undefined}
          id={`campus-panel-${active.key}`}
          aria-labelledby={tabs.length > 1 ? `campus-tab-${active.key}` : undefined}
        >
          {active.key === 'universities' ? (
            <UniversitiesSection />
          ) : (
            <BatchesSection
              filterId={universityFilter}
              onFilterChange={(university) => setParams({ tab: 'batches', university })}
            />
          )}
        </div>
      )}
    </div>
  )
}
