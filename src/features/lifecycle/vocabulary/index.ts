import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { EffectDef } from '@/features/lifecycle/effects/types'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { AnyOf } from '@/features/packs/schema/vocabulary/types'
import * as caseFacts from './caseFacts/index'
import * as clockEvents from './clockEvents/index'
import * as clockExtensions from './clockExtensions/index'
import * as clockStarts from './clockStarts/index'
import * as feeLines from './feeLines/index'
import * as fines from './fines/index'
import type { VocabularyEffectKey, VocabularyStepKey } from './keys'
import * as links from './links/index'
import * as otherCases from './otherCases/index'
import * as refunds from './refunds/index'
import * as ruleReach from './ruleReach/index'
import * as steps from './steps/index'
import type { ClockChange, VocabularyMove, VocabularyProblem } from './types'
import * as votes from './votes/index'

const MODULES = [
  clockExtensions,
  clockStarts,
  clockEvents,
  refunds,
  feeLines,
  fines,
  otherCases,
  caseFacts,
  ruleReach,
  votes,
  steps,
  links,
]

export type VocabularyEffectError = AnyOf<
  [
    clockExtensions.EffectErrors,
    clockStarts.EffectErrors,
    clockEvents.EffectErrors,
    refunds.EffectErrors,
    feeLines.EffectErrors,
    fines.EffectErrors,
    otherCases.EffectErrors,
    caseFacts.EffectErrors,
    ruleReach.EffectErrors,
    votes.EffectErrors,
    steps.EffectErrors,
    links.EffectErrors,
  ]
>

export type VocabularyFacts = Readonly<Record<string, boolean>>

export function vocabularySteps(): Readonly<Record<VocabularyStepKey, StepTypeDef>> {
  return Object.assign({}, ...MODULES.map((mod) => mod.STEPS)) as Record<
    VocabularyStepKey,
    StepTypeDef
  >
}

export function vocabularyEffects(): Readonly<Record<VocabularyEffectKey, EffectDef>> {
  return Object.assign({}, ...MODULES.map((mod) => mod.EFFECTS)) as Record<
    VocabularyEffectKey,
    EffectDef
  >
}

export function withVocabulary<K extends string, V, C extends object>(
  core: C,
  keys: readonly K[],
  read: () => Readonly<Record<K, V>>,
): C & Record<K, V> {
  const out = { ...core }
  for (const key of keys) {
    Object.defineProperty(out, key, { enumerable: true, get: () => read()[key] })
  }
  return out as C & Record<K, V>
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value !== 'object' || value === null) return value
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.map(([key, inner]) => [key, canonical(inner)]))
}

export function conditionKey(cond: FactCondition): string {
  return JSON.stringify(canonical(cond))
}

export function vocabularyEvaluateFact(
  ctx: CaseFactContext,
  cond: FactCondition,
): boolean | undefined {
  for (const mod of MODULES) {
    const answer = mod.evaluateFact(ctx, cond)
    if (answer !== undefined) return answer
  }
  return undefined
}

export async function loadVocabularyFacts(
  tx: DbOrTx,
  ref: CaseRef,
  ctx: CaseFactContext,
  signal: AbortSignal,
): Promise<VocabularyFacts> {
  const answers: Record<string, boolean> = {}
  for (const mod of MODULES) Object.assign(answers, await mod.loadFacts(tx, ref, ctx, signal))
  return answers
}

export async function vocabularyMoveProblems(
  tx: DbOrTx,
  move: VocabularyMove,
  signal: AbortSignal,
): Promise<VocabularyProblem[]> {
  const problems: VocabularyProblem[] = []
  for (const mod of MODULES) problems.push(...(await mod.moveProblems(tx, move, signal)))
  return problems
}

export function vocabularyProblemCopy(code: string): string | undefined {
  const split = code.indexOf(':')
  const base = split === -1 ? code : code.slice(0, split)
  const detail = split === -1 ? '' : code.slice(split + 1)
  for (const mod of MODULES) {
    const copy = mod.PROBLEM_COPY[base]
    if (typeof copy === 'string') return copy
    if (copy !== undefined) return copy(detail)
  }
  return undefined
}

export async function notifyClockChange(
  tx: Tx,
  change: ClockChange,
  signal: AbortSignal,
): Promise<void> {
  for (const mod of MODULES) await mod.onClockChange(tx, change, signal)
}

export async function notifyCaseOpened(tx: Tx, ref: CaseRef, signal: AbortSignal): Promise<void> {
  for (const mod of MODULES) await mod.onCaseOpened(tx, ref, signal)
}

export function vocabularySweeps() {
  return MODULES.flatMap((mod) => (mod.SWEEP === null ? [] : [mod.SWEEP]))
}
