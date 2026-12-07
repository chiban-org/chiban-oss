import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseLinks } from '@/db/schema'
import {
  type CaseKind,
  CaseKindSchema,
  type CaseRef,
  PRE_FILING_STATE,
} from '@/features/lifecycle/caseRef'
import type { PendingMove } from '@/features/lifecycle/kinds/registry'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { memberFits, memberViewOf } from '@/features/lifecycle/links/memberFilter'
import type { MoveError } from '@/features/lifecycle/runner/types'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { LinkKind } from '@/features/packs/schema'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'
import { ok, type Result } from '@/types/result'
import { reachesOf, type TownReach } from './townReach'

const CASE_TABLES = new Map<CaseKind, string>([
  ['application', 'applications'],
  ['appeal', 'appeals'],
  ['project_case', 'project_cases'],
  ['town_case', 'town_cases'],
])

async function filedCaseIds(tx: Tx, kind: CaseKind, filter: MemberFilter): Promise<string[]> {
  const table = CASE_TABLES.get(kind)
  if (table === undefined) return []
  const categories = filter.inCategory
  const inCategory =
    categories === undefined
      ? sql``
      : sql` and state_category in (${sql.join(
          categories.map((c) => sql`${c}`),
          sql`, `,
        )})`
  const rows = await tx.execute<{ id: string }>(
    sql`select id from ${sql.identifier(table)} where state <> ${PRE_FILING_STATE} and lifecycle_key is not null${inCategory} order by id`,
  )
  return rows.rows.map((r) => r.id)
}

export async function openLinkExists(
  tx: Tx,
  kind: LinkKind,
  from: CaseRef,
  to: CaseRef,
): Promise<boolean> {
  const [open] = await tx
    .select({ id: caseLinks.id })
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.linkKind, kind.key),
        eq(caseLinks.fromKind, from.kind),
        eq(caseLinks.fromId, from.id),
        eq(caseLinks.toKind, to.kind),
        eq(caseLinks.toId, to.id),
        isNull(caseLinks.endedOn),
      ),
    )
  return open !== undefined
}

export async function linkOnce(
  tx: Tx,
  kind: LinkKind,
  link: { from: CaseRef; to: CaseRef; on: CivilDate },
): Promise<void> {
  if (link.from.kind === link.to.kind && link.from.id === link.to.id) return
  if (await openLinkExists(tx, kind, link.from, link.to)) return
  await linkCases(tx, {
    linkKind: kind.key,
    from: link.from,
    to: link.to,
    targetTransitionId: null,
    createdOn: link.on,
  })
}

interface Reached {
  member: CaseRef
  reach: TownReach
}

async function fits(tx: Tx, r: Reached, on: CivilDate, signal: AbortSignal): Promise<boolean> {
  if (!r.reach.filter.caseKinds.includes(r.member.kind)) return false
  const view = await memberViewOf(tx, r.member, signal)
  return view !== null && memberFits(view, r.reach.filter, { sourceOn: on, linkOn: on })
}

async function candidatesOf(
  tx: Tx,
  reaches: TownReach[],
  on: CivilDate,
  signal: AbortSignal,
): Promise<Reached[]> {
  const found: Reached[] = []
  for (const reach of reaches) {
    const parsed = CaseKindSchema.safeParse(reach.kind.to)
    if (!parsed.success) continue
    const kind = parsed.data
    for (const id of await filedCaseIds(tx, kind, reach.filter)) {
      const r = { member: { kind, id }, reach }
      if (await fits(tx, r, on, signal)) found.push(r)
    }
  }
  return found.sort((a, b) => (a.member.id < b.member.id ? -1 : a.member.id > b.member.id ? 1 : 0))
}

export async function linkReachedCases(
  tx: Tx,
  move: PendingMove,
  signal: AbortSignal,
): Promise<Result<void, MoveError>> {
  const reaches = reachesOf(move.transition)
  if (reaches.length === 0) return ok(undefined)
  const on = move.effectiveOn
  for (const r of await candidatesOf(tx, reaches, on, signal)) {
    await lockCaseRow(tx, r.member)
    if (!(await fits(tx, r, on, signal))) continue
    await linkOnce(tx, r.reach.kind, { from: move.case, to: r.member, on })
  }
  return ok(undefined)
}
