import type { Metadata } from 'next'
import { FilterTabs } from '@/components/dataTable/FilterTabs'
import { QuickFilters } from '@/components/dataTable/QuickFilters'
import { TablePager } from '@/components/dataTable/TablePager'
import { EnforcementQueueTable } from '@/components/enforcement/EnforcementQueueTable'
import { ListHeader } from '@/components/layout/ListHeader'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { clearHref, pageHref, type RawSearchParams, readOffset } from '@/features/dataTable/params'
import { sortLinks } from '@/features/dataTable/sort'
import { loadCaseDueIndex } from '@/features/enforcement/caseDueIndex'
import { caseListFacets } from '@/features/enforcement/caseList'
import { caseChipGroups, caseStageTabs } from '@/features/enforcement/caseListChips'
import {
  CASE_FILTER_PARAMS,
  CASE_SORT,
  CASES_PATH,
  readCasesView,
} from '@/features/enforcement/caseListParams'
import { listCaseQueue } from '@/features/enforcement/caseQueue'
import { listHeldComplaints } from '@/features/enforcement/heldComplaints'
import { mayOpen } from '@/features/staffNav/navItems'
import { loadNavViewer } from '@/features/staffNav/viewer'
import { townToday } from '@/features/town/today'
import { requireStaffContext } from '@/server/requireStaff'
import { HeldComplaints } from './HeldComplaints'
import { NewCaseForms } from './NewCaseForms'

export const metadata: Metadata = { title: 'Code enforcement' }

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 25

export default async function EnforcementQueuePage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>
}) {
  const { params, sort, filters } = readCasesView(await searchParams)
  const ctx = await requireStaffContext()
  if (!mayOpen(CASES_PATH, await loadNavViewer(ctx.db, ctx.actor, ctx.signal))) {
    return <NoPermission title="Code enforcement" action="see code enforcement cases" />
  }
  const today = await townToday(ctx.db, new Date(), ctx.signal)
  const dueIndex = await loadCaseDueIndex(ctx.db, ctx.actor, today, ctx.signal)
  const [queue, facets, canManage] = await Promise.all([
    listCaseQueue(
      ctx.db,
      ctx.actor,
      { filters, sort, limit: PAGE_SIZE, offset: readOffset(params) },
      today,
      ctx.signal,
      dueIndex,
    ),
    caseListFacets(ctx.db, ctx.actor, { filters }, today, ctx.signal, dueIndex),
    hasCapability(ctx.db, ctx.actor.userId, 'enforcement.manage', ctx.signal),
  ])
  const held = canManage ? await listHeldComplaints(ctx.db, ctx.actor, ctx.signal) : []
  const links = sortLinks(CASES_PATH, params, CASE_SORT, sort)
  const clear = clearHref(CASES_PATH, params, CASE_FILTER_PARAMS)
  const pageLink = (offset: number | null) =>
    offset === null ? null : pageHref(CASES_PATH, params, String(offset))
  return (
    <main data-wide="">
      <ListHeader
        title="Code enforcement"
        lead="Newest case first. Each row shows who acts next and the deadline running."
        actions={canManage ? <NewCaseForms /> : null}
      />
      <FilterTabs label="Status" tabs={caseStageTabs(params, facets)} />
      <div className="toolbar">
        <QuickFilters
          label="Quick filters"
          groups={caseChipGroups(params, facets)}
          clearHref={clear}
        />
      </div>
      <EnforcementQueueTable rows={queue.rows} links={links} />
      <TablePager
        offset={queue.offset}
        shown={queue.rows.length}
        total={queue.total}
        prevHref={pageLink(queue.prevOffset)}
        nextHref={pageLink(queue.nextOffset)}
      />
      <HeldComplaints rows={held} />
    </main>
  )
}
