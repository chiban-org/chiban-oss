import { and, desc, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import { type CaseKind, type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import type { CaseLinkRow } from './caseLinks'

export interface MemberView {
  kind: CaseKind
  classification: string | null
  category: StateCategory
  filedOn: CivilDate | null
  facts: CaseFactContext
}

export interface FilterAnchors {
  sourceOn: CivilDate | null
  linkOn: CivilDate
}

type FiledAnchor = 'source_event' | 'link'

const DECISION_NODE_KINDS = [
  'appeals_decision',
  'planning_decision',
  'legislative_decision',
] as const

function anchorOn(anchor: FiledAnchor, anchors: FilterAnchors): CivilDate | null {
  return anchor === 'link' ? anchors.linkOn : anchors.sourceOn
}

function filedFits(filedOn: CivilDate, filed: MemberFilter['filed'], anchors: FilterAnchors) {
  if (filed?.before !== undefined) {
    const on = anchorOn(filed.before, anchors)
    if (on === null || compareCivil(filedOn, on) !== -1) return false
  }
  if (filed?.after !== undefined) {
    const on = anchorOn(filed.after, anchors)
    if (on === null || compareCivil(filedOn, on) === -1) return false
  }
  return true
}

function listed(list: readonly string[] | undefined, value: string | null): boolean {
  return list === undefined || (value !== null && list.includes(value))
}

export function memberFits(view: MemberView, filter: MemberFilter, anchors: FilterAnchors) {
  if (view.filedOn === null || !filter.caseKinds.includes(view.kind)) return false
  if (!listed(filter.classifications, view.classification)) return false
  if (!listed(filter.inCategory, view.category)) return false
  if (!filedFits(view.filedOn, filter.filed, anchors)) return false
  const running = filter.clockRunning
  if (running !== undefined) {
    const any = view.facts.clocks.some((c) => c.status === 'running' && running.includes(c.ruleKey))
    if (!any) return false
  }
  return filter.qualifies === undefined || evaluateCondition(view.facts, filter.qualifies)
}

async function standingOutcome(db: DbOrTx, member: CaseRef): Promise<DecisionFacts> {
  if (member.kind !== 'application') return {}
  const [node] = await db
    .select({ outcome: appealNodes.outcome })
    .from(appealNodes)
    .where(
      and(
        eq(appealNodes.applicationId, member.id),
        inArray(appealNodes.kind, [...DECISION_NODE_KINDS]),
      ),
    )
    .orderBy(desc(appealNodes.occurredOn), desc(appealNodes.createdAt))
    .limit(1)
  const outcome = DECISION_OUTCOMES.find((o) => o === node?.outcome)
  return outcome === undefined ? {} : { outcome }
}

async function classificationOf(db: DbOrTx, member: CaseRef, signal: AbortSignal) {
  if (member.kind !== 'application') return null
  const app = await loadApplicationContext(db, member.id, signal)
  return app?.typeBody.classification ?? null
}

export async function memberViewOf(
  db: DbOrTx,
  member: CaseRef,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<MemberView | null> {
  const row = await loadCaseRow(db, member)
  if (row === null || row.state === PRE_FILING_STATE) return null
  const receipt = (await caseEventsFor(db, member)).find(
    (e) => e.key === 'received' && e.source === 'reserved',
  )
  return {
    kind: member.kind,
    classification: await classificationOf(db, member, signal),
    category: row.stateCategory,
    filedOn: receipt?.effectiveOn ?? null,
    facts: await loadFactContext(db, member, signal, await standingOutcome(db, member), now),
  }
}

export async function matchesFilter(
  db: DbOrTx,
  member: CaseRef,
  filter: MemberFilter,
  link: CaseLinkRow,
  signal: AbortSignal,
  at: { sourceOn?: CivilDate | null; now?: Date } = {},
): Promise<boolean> {
  if (link.endedOn !== null || !filter.caseKinds.includes(member.kind)) return false
  const view = await memberViewOf(db, member, signal, at.now)
  const anchors = { sourceOn: at.sourceOn ?? null, linkOn: link.createdOn as CivilDate }
  return view !== null && memberFits(view, filter, anchors)
}
