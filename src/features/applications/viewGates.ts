import type { Db } from '@/db/client'
import { boardOfApplication } from '@/features/boards/boardOf'
import { evaluateGates, type GateResult } from '@/features/gates/evaluateGates'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import type { ApplicationContext } from './context'
import { type PinnedMoves, targetsAhead } from './pinnedNextMoves'

export type GateGroups = { to: ApplicationContext['state']; results: GateResult[] }[]

const GATED_ENTRIES: readonly StateCategory[] = [
  'intake',
  'open',
  'decided',
  'active',
  'closed_approved',
]

export async function evaluateViewGates(
  db: Db,
  input: {
    app: ApplicationContext
    pinned: PinnedMoves | null
    nextTransitions: readonly ApplicationContext['state'][]
    today: CivilDate
  },
  signal: AbortSignal,
): Promise<{ gates: GateGroups; gatesAhead: GateGroups }> {
  const { app, pinned, nextTransitions, today } = input
  const board = boardOfApplication(app) !== null
  const ahead = (targetsAhead(pinned, app.stateKey, board) as ApplicationContext['state'][]).filter(
    (to) => !nextTransitions.includes(to),
  )
  const categoryOf = (to: string) => pinned?.lifecycle.states.find((s) => s.key === to)?.category
  return await db.transaction(async (tx) => {
    const evaluate = async (targets: readonly ApplicationContext['state'][]) => {
      const out: GateGroups = []
      for (const to of targets) {
        const category = categoryOf(to)
        const results =
          category === undefined || !GATED_ENTRIES.includes(category)
            ? []
            : await evaluateGates(tx, app, category, today, signal)
        out.push({ to, results })
      }
      return out
    }
    return { gates: await evaluate(nextTransitions), gatesAhead: await evaluate(ahead) }
  })
}
