import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, caseTransitions, townCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseFactContext, CaseFactLink } from '@/features/lifecycle/facts/caseFacts'
import { type CaseRow, hasCaseTable, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import type { LinkKind } from '@/features/packs/schema'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'
import { type CaseLinkRow, linksOf } from './caseLinks'

export type LinkedFactsLoader = ((other: CaseRef) => Promise<CaseFactContext>) | null

export interface LinkedEnd {
  row: CaseRow | null
  events: readonly string[]
  number: string | null
  facts: CaseFactContext | null
}

async function targetKeyOf(db: DbOrTx, link: CaseLinkRow): Promise<string | null> {
  if (link.targetTransitionId === null) return null
  const [row] = await db
    .select({ key: caseTransitions.transitionKey, supersededBy: caseTransitions.supersededBy })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, link.targetTransitionId))
  return row === undefined || row.supersededBy !== null ? null : row.key
}

async function numberOf(db: DbOrTx, other: CaseRef): Promise<string | null> {
  if (other.kind === 'application') {
    const [row] = await db
      .select({ number: applications.number })
      .from(applications)
      .where(eq(applications.id, other.id))
    return row?.number ?? null
  }
  if (other.kind === 'town_case') {
    const [row] = await db
      .select({ number: townCases.number })
      .from(townCases)
      .where(eq(townCases.id, other.id))
    return row?.number ?? null
  }
  return null
}

async function endOf(
  db: DbOrTx,
  other: CaseRef,
  linkedFacts: LinkedFactsLoader,
): Promise<LinkedEnd> {
  const row = hasCaseTable(other.kind) ? await loadCaseRow(db, other) : null
  if (row === null) return { row: null, events: [], number: null, facts: null }
  return {
    row,
    events: (await caseEventsFor(db, other)).map((e) => e.key),
    number: await numberOf(db, other),
    facts: linkedFacts === null ? null : await linkedFacts(other),
  }
}

export function factLinkOf(
  link: CaseLinkRow,
  view: { incoming: boolean; kind: LinkKind | undefined; targetTransition: string | null },
  end: LinkedEnd,
): CaseFactLink {
  const loaded =
    end.row === null
      ? {}
      : {
          shape: shapeOf(view.kind ?? {}),
          ...(end.facts === null ? {} : { otherFacts: end.facts }),
        }
  return {
    kind: link.linkKind,
    direction: view.incoming ? 'incoming' : 'outgoing',
    endedOn: link.endedOn as CivilDate | null,
    targetTransition: view.targetTransition,
    otherState: end.row?.state ?? null,
    otherCategory: end.row?.stateCategory ?? null,
    otherEvents: [...end.events],
    otherNumber: end.number,
    ...loaded,
  }
}

export async function linkFactsOf(
  db: DbOrTx,
  ref: CaseRef,
  linkedFacts: LinkedFactsLoader = null,
): Promise<CaseFactLink[]> {
  const kinds = new Map((loadPack().linkKinds ?? []).map((k) => [k.key, k]))
  const out: CaseFactLink[] = []
  for (const link of await linksOf(db, ref)) {
    const incoming = link.toKind === ref.kind && link.toId === ref.id
    const other: CaseRef = incoming
      ? { kind: link.fromKind, id: link.fromId }
      : { kind: link.toKind, id: link.toId }
    const view = {
      incoming,
      kind: kinds.get(link.linkKind),
      targetTransition: await targetKeyOf(db, link),
    }
    out.push(factLinkOf(link, view, await endOf(db, other, linkedFacts)))
  }
  return out
}
