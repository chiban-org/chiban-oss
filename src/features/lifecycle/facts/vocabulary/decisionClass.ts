import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { parentLinkOf } from '@/features/lifecycle/links/caseLinks'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import type {
  DECISION_OF,
  DecisionClass,
  DecisionClassCondition,
} from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
import { packUsesFact } from '@/features/lifecycle/vocabulary/caseFacts/packUses'
import type { VocabularyAnswers } from '@/features/lifecycle/vocabulary/types'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

type MoveRow = typeof caseTransitions.$inferSelect
type Of = (typeof DECISION_OF)[number]

const DECIDING: readonly StateCategory[] = ['decided', 'closed_approved', 'closed_denied']

function answerKey(of: Of, decisionClass: DecisionClass): string {
  return `decisionClass:${of}=${decisionClass}`
}

export function moveDecisionClass(row: MoveRow): DecisionClass | null {
  return recordedTransition(loadPack(), row)?.decisionClass ?? null
}

function enteredDeciding(row: MoveRow): boolean {
  if (row.toState === null || row.supersededBy !== null || row.supersededAt !== null) return false
  const lifecycle = (loadPack().lifecycles ?? []).find(
    (l) => l.key === row.lifecycleKey && l.version === row.lifecycleVersion,
  )
  const category = lifecycle?.states.find((s) => s.key === row.toState)?.category
  return category !== undefined && DECIDING.includes(category)
}

export async function latestDecisionClass(db: DbOrTx, ref: CaseRef): Promise<DecisionClass | null> {
  const decision = (await caseTransitionsFor(db, ref)).filter(enteredDeciding).at(-1)
  return decision === undefined ? null : moveDecisionClass(decision)
}

export async function decisionClassOfMove(
  db: DbOrTx,
  transitionId: string | null,
): Promise<DecisionClass | null> {
  if (transitionId === null) return null
  const [row] = await db.select().from(caseTransitions).where(eq(caseTransitions.id, transitionId))
  return row === undefined ? null : moveDecisionClass(row)
}

export function decisionClassHolds(ctx: CaseFactContext, cond: DecisionClassCondition): boolean {
  return cond.in.some((c) => ctx.vocabulary?.[answerKey(cond.of, c)] === true)
}

export async function loadDecisionClassAnswers(
  db: DbOrTx,
  ref: CaseRef,
): Promise<VocabularyAnswers> {
  if (!packUsesFact('decisionClass')) return {}
  const answers: Record<string, boolean> = {}
  const own = await latestDecisionClass(db, ref)
  if (own !== null) answers[answerKey('latest_decision', own)] = true
  const parent = await parentLinkOf(db, ref)
  const parentClass =
    parent === null ? null : await latestDecisionClass(db, { kind: parent.toKind, id: parent.toId })
  if (parentClass !== null) answers[answerKey('parent_decision', parentClass)] = true
  return answers
}
