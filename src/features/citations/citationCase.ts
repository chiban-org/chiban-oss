import { and, desc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { type CitationRow, citations, clocks, enforcementCases } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { citationRuleAt } from '@/features/citations/citationRule'
import type { ClockRow } from '@/features/clocks/adjustClock'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import {
  type CaseMoveOutcome,
  type CaseMoveRequest,
  moveCase,
} from '@/features/lifecycle/kinds/moveCase'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export function citationRef(citationId: string): CaseRef {
  return { kind: 'citation', id: citationId }
}

export function citationLifecycleOf(pack: Pack = loadPack()): Lifecycle {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'citation')
  const key = declared[0]?.key
  const latest = declared
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
  if (latest === null) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no citation lifecycle')
  }
  return latest
}

function citationLinkKind(pack: Pack = loadPack()): string {
  const kind = (pack.linkKinds ?? []).find(
    (k) => k.from === 'citation' && k.to === 'enforcement_case',
  )
  if (kind === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack links no citation to its case')
  }
  return kind.key
}

export interface IssuedResponse {
  due: SubjectDue
  unit: 'days' | 'business_days'
}

async function alignResponseClock(tx: Tx, ref: CaseRef, response: IssuedResponse) {
  const { due } = response
  await tx
    .update(clocks)
    .set({
      lengthUnit: response.unit,
      computedDue: due.due,
      currentDue: due.due,
      rolledFrom: due.rolledFrom,
      countingMethod: due.countingMethod,
    })
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        eq(clocks.ruleKey, due.ruleKey),
        eq(clocks.status, 'running'),
      ),
    )
}

export async function openIssuedCitation(
  tx: Tx,
  actor: AnyActor,
  input: { citationId: string; caseId: string; issuedOn: CivilDate; response: IssuedResponse },
  run: { signal: AbortSignal; now: Date },
): Promise<void> {
  const ref = citationRef(input.citationId)
  await linkCases(tx, {
    linkKind: citationLinkKind(),
    from: ref,
    to: { kind: 'enforcement_case', id: input.caseId },
    targetTransitionId: null,
    createdOn: input.issuedOn,
  })
  const opened = await openCase(
    tx,
    actor,
    { case: ref, onDate: input.issuedOn, expectedRowVersion: 0 },
    run.signal,
    run.now,
  )
  if (!opened.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The citation could not be opened', {
      error: opened.error,
    })
  }
  if (input.response.unit !== 'days') await alignResponseClock(tx, ref, input.response)
}

export async function responseClockOf(
  db: DbOrTx,
  citation: Pick<CitationRow, 'id' | 'ruleKey' | 'ruleVersion'>,
): Promise<ClockRow> {
  const ruleKey = citationRuleAt(citation.ruleKey, citation.ruleVersion).responseRuleKey
  const [clock] = await db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, 'citation'),
        eq(clocks.caseId, citation.id),
        eq(clocks.ruleKey, ruleKey),
      ),
    )
    .orderBy(desc(clocks.createdAt))
    .limit(1)
  if (clock === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A citation has no response clock', {
      citationId: citation.id,
    })
  }
  return clock
}

export async function responseDueOf(
  db: DbOrTx,
  citation: Pick<CitationRow, 'id' | 'ruleKey' | 'ruleVersion'>,
): Promise<SubjectDue> {
  const clock = await responseClockOf(db, citation)
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  if (rule.kind !== 'clock') {
    throw new AppError(ErrorIds.PACK_INVALID, 'A citation response rule is not a clock', {
      key: clock.ruleKey,
    })
  }
  return subjectDueOfClock(clock, rule)
}

export async function withResponseDue<T extends CitationRow>(
  db: DbOrTx,
  citation: T,
): Promise<T & { responseDue: SubjectDue }> {
  return { ...citation, responseDue: await responseDueOf(db, citation) }
}

export async function lockCaseOfCitation(tx: Tx, citationId: string) {
  const [owner] = await tx
    .select({ caseId: citations.caseId })
    .from(citations)
    .where(eq(citations.id, citationId))
  if (owner === undefined) return null
  const [kase] = await tx
    .select()
    .from(enforcementCases)
    .where(eq(enforcementCases.id, owner.caseId))
    .for('update')
  return kase ?? null
}

export interface CitationMove {
  citationId: string
  purpose: MovePurpose
  effectiveOn: CivilDate
  outcome?: string
}

export async function moveCitation(
  tx: Tx,
  actor: AnyActor,
  move: CitationMove,
  run: { signal: AbortSignal; now: Date },
): Promise<CaseMoveOutcome> {
  const request: CaseMoveRequest = {
    case: citationRef(move.citationId),
    purpose: move.purpose,
    effectiveOn: move.effectiveOn,
    ...(move.outcome === undefined ? {} : { outcome: move.outcome }),
  }
  const moved = await moveCase(tx, actor, request, run.signal, run.now)
  if (!moved.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A citation move was refused', {
      citationId: move.citationId,
      purpose: move.purpose,
      error: moved.error,
    })
  }
  return moved.value
}
