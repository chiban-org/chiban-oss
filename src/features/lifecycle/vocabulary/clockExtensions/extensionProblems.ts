import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import {
  capProblem,
  extensionKindOf,
  requestedDays,
} from '@/features/lifecycle/clocks/extensionKinds'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { EXTEND_EFFECTS } from '@/features/packs/schema/vocabulary/clockExtensions'
import type { VocabularyMove, VocabularyProblem } from '../types'
import {
  type FractionCap,
  fractionProblem,
  latestClockOf,
  poolProblem,
  priorExtensions,
} from './usage'

type Effect = Readonly<Record<string, unknown>>

const OPEN_OR_LAPSED: readonly string[] = ['running', 'overdue', 'lapsed']

function clocksNamed(effect: Effect): string[] {
  return effect.type === 'extend_clock'
    ? [effect.clock as string]
    : ((effect.clocks as string[] | undefined) ?? [])
}

async function capOf(db: DbOrTx, ref: CaseRef, effect: Effect, days: number) {
  for (const key of clocksNamed(effect)) {
    const clock = await latestClockOf(db, ref, key)
    if (clock === null || !OPEN_OR_LAPSED.includes(clock.status)) continue
    const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
    const kind = rule.kind === 'clock' ? extensionKindOf(rule, effect.kind as string) : null
    if (kind === null) continue
    const problem = capProblem(kind, await priorExtensions(db, clock.id), days)
    if (problem !== null) return problem
  }
  return null
}

async function effectProblem(db: DbOrTx, ref: CaseRef, effect: Effect, days: number) {
  const fraction = effect.capFractionOf as FractionCap | undefined
  const kind = effect.kind as string
  return (
    (await capOf(db, ref, effect, days)) ??
    (await fractionProblem(db, ref, { kind, days, cap: fraction })) ??
    (await poolProblem(db, ref, { ruleKeys: clocksNamed(effect), days }))
  )
}

export async function extensionMoveProblems(
  db: DbOrTx,
  move: VocabularyMove,
): Promise<VocabularyProblem[]> {
  const payload = move.payload
  if (payload === null) return []
  for (const effect of move.transition.effects ?? []) {
    if (!EXTEND_EFFECTS.includes(effect.type)) continue
    const days = requestedDays(effect, payload)
    if (days === null) continue
    const problem = await effectProblem(db, move.case, effect, days)
    if (problem !== null) return [{ code: problem, as: 'payload_invalid' }]
  }
  return []
}
