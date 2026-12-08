import { and, desc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { appeals, caseParticipants, caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { parentLinkOf } from '@/features/lifecycle/links/caseLinks'
import { packUsesFact } from '@/features/lifecycle/vocabulary/caseFacts/packUses'
import type { ParticipatedCondition } from '@/features/lifecycle/vocabulary/caseFacts/participatedFact'
import type { VocabularyAnswers } from '@/features/lifecycle/vocabulary/types'
import type { CivilDate } from '@/types/civilDate'
import { type ParticipantLine, sameParticipant } from './participantLines'

const ANSWER = 'participated:appellant:parent'

export interface ParticipantSource {
  source: 'hearing' | 'comment_period'
  transitionId: string | null
  on: CivilDate
}

export async function writeParticipants(
  tx: Tx,
  owner: CaseRef,
  lines: readonly ParticipantLine[],
  from: ParticipantSource,
): Promise<void> {
  if (lines.length === 0) return
  await tx.insert(caseParticipants).values(
    lines.map((line) => ({
      caseKind: owner.kind,
      caseId: owner.id,
      name: line.name,
      address: line.address,
      mode: line.mode ?? 'written',
      source: from.source,
      sourceTransitionId: from.transitionId,
      participatedOn: line.on ?? from.on,
    })),
  )
}

export async function latestMoveId(tx: Tx, ref: CaseRef, transitionKey: string) {
  const [row] = await tx
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.transitionKey, transitionKey),
        isNull(caseTransitions.supersededBy),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  return row?.id ?? null
}

async function participantNames(db: DbOrTx, ref: CaseRef): Promise<string[]> {
  const rows = await db
    .select({ name: caseParticipants.name, superseded: caseTransitions.supersededAt })
    .from(caseParticipants)
    .leftJoin(caseTransitions, eq(caseTransitions.id, caseParticipants.sourceTransitionId))
    .where(and(eq(caseParticipants.caseKind, ref.kind), eq(caseParticipants.caseId, ref.id)))
  return rows.filter((r) => r.superseded === null).map((r) => r.name)
}

async function appellantOf(db: DbOrTx, ref: CaseRef): Promise<string | null> {
  if (ref.kind !== 'appeal') return null
  const [row] = await db
    .select({ name: appeals.appellantName })
    .from(appeals)
    .where(eq(appeals.id, ref.id))
  return row?.name ?? null
}

export async function loadParticipatedAnswers(
  db: DbOrTx,
  ref: CaseRef,
): Promise<VocabularyAnswers> {
  if (!packUsesFact('participated')) return {}
  const appellant = await appellantOf(db, ref)
  const parent = appellant === null ? null : await parentLinkOf(db, ref)
  if (appellant === null || parent === null) return {}
  const names = await participantNames(db, { kind: parent.toKind, id: parent.toId })
  return names.some((n) => sameParticipant(n, appellant)) ? { [ANSWER]: true } : {}
}

export function participatedHolds(ctx: CaseFactContext, _cond: ParticipatedCondition): boolean {
  return ctx.vocabulary?.[ANSWER] === true
}
