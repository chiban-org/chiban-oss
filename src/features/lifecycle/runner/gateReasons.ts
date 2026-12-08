import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { evaluateGates } from '@/features/gates/evaluateGates'
import { gateDetail } from '@/features/gates/gateDetail'
import { transitionSkipsGates } from '@/features/lifecycle/kinds/applicationChecks'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { mappedStates } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'

function enteredCategories(
  t: LifecycleTransition,
  lifecycle: Lifecycle,
  from: StateCategory,
): StateCategory[] {
  const targets = mappedStates(t.to)
  const categories = targets.map((state) => stateOf(lifecycle, state).category)
  return [...new Set(categories)].filter((category) => category !== from)
}

export async function gateReasonsFor(
  db: DbOrTx,
  app: ApplicationContext,
  t: LifecycleTransition,
  lifecycle: Lifecycle,
  fromCategory: StateCategory,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  if (transitionSkipsGates(t)) return []
  const reasons: string[] = []
  for (const category of enteredCategories(t, lifecycle, fromCategory)) {
    const results = await db.transaction((tx) => evaluateGates(tx, app, category, today, signal))
    for (const gate of results) {
      if (gate.effective === 'blocked' && gate.outcome.status !== 'pass') {
        reasons.push(gateDetail(gate.label, gate.outcome.reason))
      }
    }
  }
  return [...new Set(reasons)]
}
