import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, caseTransitions, parcels, projects } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import type { PublicPage } from '@/features/hearings/publicMeetings'
import { latestBodyOutcomes, operativeDecisionOf } from '@/features/lifecycle/readers/outcomeMoves'
import { publicTextOf } from '@/features/lifecycle/readers/publicText'
import { loadPack } from '@/features/packs/loadPack'
import type { DecisionOutcome } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface PublicLegislativeOutcome {
  applicationId: string
  applicationNumber: string
  outcome: DecisionOutcome
  result: string
  text: string
  decidedOn: CivilDate
  parcel: { id: string; address: string | null }
}

export const LEGISLATIVE_PAGE_SIZE = 20

function decidingTransitionKeys(): string[] {
  const keys = (loadPack().lifecycles ?? []).flatMap((lifecycle) =>
    lifecycle.transitions
      .filter((t) => (t.effects ?? []).some((e) => e.type === 'add_decision_node'))
      .map((t) => t.key),
  )
  return [...new Set(keys)]
}

async function decidedApplicationIds(db: DbOrTx): Promise<string[]> {
  const keys = decidingTransitionKeys()
  if (keys.length === 0) return []
  const rows = await db
    .selectDistinct({ id: caseTransitions.caseId })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, 'application'),
        isNull(caseTransitions.supersededBy),
        isNull(caseTransitions.supersededAt),
        inArray(caseTransitions.transitionKey, keys),
      ),
    )
  const signal = new AbortController().signal
  const ids: string[] = []
  for (const { id } of rows) {
    const app = await loadApplicationContext(db, id, signal)
    if (app !== null && legislativeBoardOf(app) !== null) ids.push(id)
  }
  return ids
}

async function textOf(db: DbOrTx, applicationId: string): Promise<string> {
  const found = await operativeDecisionOf(db, { kind: 'application', id: applicationId })
  if (found === null) return ''
  return (
    publicTextOf(found.transition, found.move.outcome, found.move.effectiveOn as CivilDate) ?? ''
  )
}

export async function loadPublicBodyOutcomes(
  db: DbOrTx,
  options: { page: number },
  signal: AbortSignal,
): Promise<{ outcomes: PublicLegislativeOutcome[]; page: PublicPage }> {
  signal.throwIfAborted()
  const page = Math.max(1, Math.floor(options.page))
  const latest = await latestBodyOutcomes(db, await decidedApplicationIds(db))
  if (latest.size === 0) return { outcomes: [], page: { page, hasNext: false } }
  const rows = await db
    .select({
      id: applications.id,
      number: applications.number,
      parcelId: projects.parcelId,
      address: parcels.siteAddress,
    })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .leftJoin(parcels, eq(parcels.id, projects.parcelId))
    .where(inArray(applications.id, [...latest.keys()]))
    .orderBy(asc(applications.number))
  const outcomes = await Promise.all(
    rows.map(async (row): Promise<PublicLegislativeOutcome> => {
      const decision = latest.get(row.id)
      return {
        applicationId: row.id,
        applicationNumber: row.number,
        outcome: decision?.outcome ?? 'approved',
        result: decision?.label ?? 'Decided',
        text: await textOf(db, row.id),
        decidedOn: decision?.votedOn ?? ('' as CivilDate),
        parcel: { id: row.parcelId, address: row.address },
      }
    }),
  )
  outcomes.sort(
    (a, b) =>
      b.decidedOn.localeCompare(a.decidedOn) ||
      b.applicationNumber.localeCompare(a.applicationNumber),
  )
  const start = (page - 1) * LEGISLATIVE_PAGE_SIZE
  return {
    outcomes: outcomes.slice(start, start + LEGISLATIVE_PAGE_SIZE),
    page: { page, hasNext: outcomes.length > start + LEGISLATIVE_PAGE_SIZE },
  }
}
