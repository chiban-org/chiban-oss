import type { DbOrTx } from '@/db/client'
import type { PlanInput } from '@/features/applications/plan/planInput'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { isSuspendedCase } from '@/features/lifecycle/entered'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface PinnedFacts {
  category: StateCategory
  stepTypes: ReadonlySet<string>
  recordedPurposes: ReadonlySet<string>
  closeFollows: boolean
  suspended: boolean
}

const DECISION_FOLLOWS: readonly StateCategory[] = ['decided', 'active', 'closed_denied']
const DECISION_OWED: readonly StateCategory[] = ['decided', 'active']

export async function loadPinnedFacts(
  db: DbOrTx,
  ref: CaseRef,
  plan: PlanInput | null,
): Promise<PinnedFacts | null> {
  if (plan === null) return null
  const recorded = await caseTransitionsFor(db, ref)
  const recordedPurposes = new Set<string>()
  for (const row of recorded) {
    const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
    const purpose = lifecycle.transitions.find((t) => t.key === row.transitionKey)?.purpose
    if (purpose !== undefined) recordedPurposes.add(purpose)
  }
  const ahead = [...plan.next, ...plan.ahead]
  return {
    category: plan.status.category,
    stepTypes: new Set([
      ...plan.next.map((t) => t.action.type),
      ...recorded.map((r) => r.stepType),
    ]),
    recordedPurposes,
    closeFollows: ahead.some((t) => t.purpose === 'close'),
    suspended: await isSuspendedCase(db, ref),
  }
}

export function showsBoardPanel(facts: PinnedFacts | null | undefined): boolean {
  return facts == null || facts.stepTypes.has('body_vote')
}

export function showsInspectionsPanel(
  facts: PinnedFacts | null | undefined,
  hasHistory: boolean,
): boolean | null {
  if (facts == null) return null
  return hasHistory || facts.category === 'active' || facts.closeFollows
}

export function noticePhase(
  facts: PinnedFacts | null | undefined,
): { open: boolean; owed: boolean } | null {
  if (facts == null) return null
  const decided = facts.recordedPurposes.has('decide') && !facts.suspended
  return {
    open: decided && DECISION_FOLLOWS.includes(facts.category),
    owed: decided && DECISION_OWED.includes(facts.category),
  }
}
