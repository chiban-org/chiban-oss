import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseLinks, caseTransitions, feeAssessments } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { disqualificationGround } from '@/features/lifecycle/disqualifications/checks'
import { listOf, withoutDeadlines } from '@/features/lifecycle/facts/deadlineConditions'
import { describeUnmet } from '@/features/lifecycle/facts/describeUnmet'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { linkKindOf } from '@/features/lifecycle/links/caseLinks'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { gateReasonsFor } from '@/features/lifecycle/runner/gateReasons'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { vocabularyMoveProblems } from '@/features/lifecycle/vocabulary'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { slotReasons } from '@/features/slots/deciderSlot'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'

export interface BlockedMove {
  transitionKey: string
  label: string
  reasons: string[]
  slotReasons: string[]
  settingOff: boolean
}

export const APPROVAL_FEES_HINT =
  'The approval fee was paid or a payment is pending; resolve it by hand.'

function labelOf(key: string): string {
  const found = (loadPack().lifecycles ?? [])
    .flatMap((l) => l.transitions)
    .find((t) => t.key === key)
  return found?.label ?? key
}

async function openChallenges(db: DbOrTx, ref: CaseRef, keys: string[]): Promise<string[]> {
  const targets = await db
    .select({ id: caseTransitions.id, key: caseTransitions.transitionKey })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        inArray(caseTransitions.transitionKey, keys),
        isNull(caseTransitions.supersededBy),
      ),
    )
  if (targets.length === 0) return []
  const links = await db
    .select()
    .from(caseLinks)
    .where(
      and(
        inArray(
          caseLinks.targetTransitionId,
          targets.map((t) => t.id),
        ),
        isNull(caseLinks.endedOn),
      ),
    )
  return links.map((link) => {
    const target = targets.find((t) => t.id === link.targetTransitionId)
    const name = linkKindOf(link.linkKind)?.label ?? link.linkKind
    return `${name} open against ${labelOf(target?.key ?? '')}.`
  })
}

async function feesHeld(db: DbOrTx, ref: CaseRef, signal: AbortSignal): Promise<boolean> {
  const [assessed] = await db
    .select({ id: feeAssessments.id })
    .from(feeAssessments)
    .where(and(eq(feeAssessments.applicationId, ref.id), eq(feeAssessments.stage, 'at_approval')))
    .limit(1)
  if (assessed === undefined) return false
  const balance = await feeBalance(db, ref.id, signal)
  const paid = balance.lines.some((l) => l.stage === 'at_approval' && l.paidCents > 0)
  return paid || balance.pendingAttempts > 0 || balance.unknownAttempts > 0
}

async function guardReasons(
  db: DbOrTx,
  ref: CaseRef,
  t: LifecycleTransition,
  categories: { from: StateCategory; to: StateCategory | null },
  signal: AbortSignal,
): Promise<string[]> {
  const reasons: string[] = []
  const fees: string[] = []
  for (const effect of t.effects ?? []) {
    if (effect.type === 'supersede') {
      reasons.push(...(await openChallenges(db, ref, effect.transitions as string[])))
    }
    if (effect.type === 'reverse_fees') {
      const leaving = effect.leaving as StateCategory[]
      const leaves =
        leaving.includes(categories.from) &&
        (categories.to === null || !leaving.includes(categories.to))
      if (leaves && (await feesHeld(db, ref, signal))) fees.push(APPROVAL_FEES_HINT)
    }
  }
  return [...reasons, ...fees]
}

async function disqualifiedReason(
  db: DbOrTx,
  ref: CaseRef,
  viewer: Actor,
  t: LifecycleTransition,
  today: CivilDate,
): Promise<string[]> {
  if (viewer.kind !== 'staff' || (t.actors[0] ?? 'official') !== 'official') return []
  const ground = await disqualificationGround(db, ref, viewer.userId, today)
  return ground === null
    ? []
    : [`You are disqualified on this case: ${ground}. Another official decides it.`]
}

export async function blockedMoves(
  db: DbOrTx,
  ref: CaseRef,
  viewer: Actor,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<BlockedMove[]> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return []
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const facts = await loadFactContext(db, ref, signal, {}, now)
  const today = await townToday(db, now, signal)
  const app = ref.kind === 'application' ? await loadApplicationContext(db, ref.id, signal) : null
  const out: BlockedMove[] = []
  for (const move of await availableMoves(db, ref, viewer, signal, now)) {
    const t = lifecycle.transitions.find((x) => x.key === move.transitionKey)
    if (t === undefined) continue
    const judged = t.lateEntry === true ? withoutDeadlines(t.when) : listOf(t.when)
    const unmet = judged.filter((c) => !evaluateCondition({ ...facts, moveOn: today }, c))
    const target = typeof t.to === 'string' ? stateOf(lifecycle, t.to).category : null
    const gates =
      app === null
        ? []
        : await gateReasonsFor(db, app, t, lifecycle, row.stateCategory, today, signal)
    const held = await slotReasons(db, ref, t, viewer, today, signal)
    const problems = await vocabularyMoveProblems(
      db,
      { case: ref, transition: t, payload: null, effectiveOn: today, now },
      signal,
    )
    const reasons = [
      ...new Set([
        ...(await disqualifiedReason(db, ref, viewer, t, today)),
        ...unmet.map((c) => describeUnmet(c, facts)),
        ...(await guardReasons(db, ref, t, { from: row.stateCategory, to: target }, signal)),
        ...gates,
        ...held,
        ...problems.map((p) => moveProblemCopy(p.code)),
      ]),
    ]
    const settingOff = unmet.some((c) => c.fact === 'localOption')
    if (reasons.length > 0) {
      out.push({ transitionKey: t.key, label: t.label, reasons, slotReasons: held, settingOff })
    }
  }
  return out
}
