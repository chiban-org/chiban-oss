import { and, inArray, ne, not } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, certificatesOfOccupancy } from '@/db/schema'
import {
  type ApplicationTypeBody,
  boardKindOf,
} from '@/features/applications/applicationTypeSchema'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import { expiryDates } from '@/features/applications/expiryDates'
import { withStageFacts } from '@/features/applications/stageFacts'
import { getVersion } from '@/features/config/store'
import { withheldByDeclaredRuleSql } from '@/features/disclosure/withheld'
import { isSuspendedApplication } from '@/features/lifecycle/applicationStanding'
import { type ApplicationStatus, applicationStatusOf } from '@/features/lifecycle/caseStatus'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { type LatestDecision, latestDecisions } from '@/features/parcels/boardOutcomes'
import {
  APPROVING_OUTCOMES,
  applicationOpenGroup,
  decisionOutcome,
} from '@/features/parcels/openGroups'
import {
  type ParcelRecordSummary,
  registerParcelRecordSource,
  type Viewer,
} from '@/features/parcels/recordSources'
import { hasFullRecordAccess } from '@/features/projects/access'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export const NOT_ACCEPTED_REASON = 'not_accepted_incomplete'
const NOT_ACCEPTED_LABEL = 'Not accepted as complete'

const LEGISLATIVE_OUTCOME_CATEGORIES: readonly StateCategory[] = [
  'decided',
  'closed_denied',
  'closed_approved',
]

const NOTICE_NOT_FILED: ParcelRecordSummary['status'] = {
  label: 'Decided, notice not yet filed',
  chip: 'neutral',
}

function certificateLabel(status: ApplicationStatus, certificateIssuedOn: string | undefined) {
  return status.category === 'closed_approved' && certificateIssuedOn !== undefined
    ? `Certificate of occupancy issued ${formatCivilDate(certificateIssuedOn)}`
    : status.label
}

function statusOf(
  row: { status: ApplicationStatus; closureReason: string | null },
  certificateIssuedOn: string | undefined,
  decision: { latest: LatestDecision | undefined; publicView: boolean },
): ParcelRecordSummary['status'] {
  const { latest, publicView } = decision
  const { category } = row.status
  if (latest?.label !== undefined && LEGISLATIVE_OUTCOME_CATEGORIES.includes(category)) {
    return { label: latest.label, chip: latest.outcome === 'denied' ? 'failed' : 'passed' }
  }
  if (category === 'decided' && latest !== undefined) {
    if (publicView && latest.filedOn === null) return NOTICE_NOT_FILED
    return decisionOutcome(latest.outcome, latest.boardKind)
  }
  if (category === 'closed_denied' && row.closureReason === NOT_ACCEPTED_REASON) {
    return { label: NOT_ACCEPTED_LABEL, chip: 'failed' }
  }
  return {
    label: certificateLabel(row.status, certificateIssuedOn),
    chip: applicationChipStatus(row.status),
  }
}

function seesFullRecord(viewer: Viewer): boolean {
  return viewer.kind === 'actor' && hasFullRecordAccess(viewer.actor)
}

export async function summarizeApplications(
  db: DbOrTx,
  ids: string[],
  viewer: Viewer,
  signal: AbortSignal,
): Promise<ParcelRecordSummary[]> {
  const full = seesFullRecord(viewer)
  const rows = await withStageFacts(
    db,
    await db
      .select()
      .from(applications)
      .where(
        and(
          inArray(applications.id, ids),
          full ? undefined : ne(applications.state, 'draft'),
          full ? undefined : not(withheldByDeclaredRuleSql('application', applications.id)),
        ),
      ),
  )
  const certificates = await db
    .select({
      applicationId: certificatesOfOccupancy.applicationId,
      issuedOn: certificatesOfOccupancy.issuedOn,
    })
    .from(certificatesOfOccupancy)
    .where(inArray(certificatesOfOccupancy.applicationId, ids))
  const expiries = await expiryDates(
    db,
    rows.map((r) => r.id),
  )
  const decisions = await latestDecisions(
    db,
    rows.map((r) => r.id),
  )
  const out: ParcelRecordSummary[] = []
  for (const row of rows) {
    const pins = row.configPins as { applicationType: string }
    const type = await getVersion(db, pins.applicationType, signal)
    const status = applicationStatusOf(row, row.hold)
    const body = type?.body as ApplicationTypeBody | undefined
    const title = body?.label ?? row.applicationTypeKey
    const decision = decisions.get(row.id)
    const openAs = applicationOpenGroup({
      state: row.state,
      stateCategory: row.stateCategory,
      suspended: await isSuspendedApplication(db, row.id, row.stateCategory),
      board: boardKindOf(body?.classification) !== null || decision !== undefined,
      approved: decision !== undefined && APPROVING_OUTCOMES.includes(decision.outcome),
    })
    out.push({
      kind: 'application',
      recordId: row.id,
      title,
      type: { key: row.applicationTypeKey, label: title },
      number: row.number,
      status: statusOf(
        { status, closureReason: row.closureReason },
        certificates.find((c) => c.applicationId === row.id)?.issuedOn,
        { latest: decision, publicView: viewer.kind === 'public' },
      ),
      closed: openAs === null,
      openAs,
      date: (row.issuedOn ?? row.receivedDate) as CivilDate | null,
      dates: {
        filed: row.receivedDate as CivilDate | null,
        issued: row.issuedOn as CivilDate | null,
        expires: expiries.get(row.id) ?? null,
        closed: row.decidedOn as CivilDate | null,
      },
      href: full ? `/staff/applications/${row.id}` : null,
    })
  }
  return out
}

export function registerApplicationRecordSource(): void {
  registerParcelRecordSource({ kind: 'application', summarize: summarizeApplications })
}

registerApplicationRecordSource()
