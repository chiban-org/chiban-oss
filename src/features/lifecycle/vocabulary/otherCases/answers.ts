import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { conditionKey } from '@/features/lifecycle/vocabulary'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { VocabularyAnswers } from '../types'

const PREFIX = 'otherCases:'
const DATA = '\u0001'

function keyOf(cond: FactCondition): string {
  return `${PREFIX}${conditionKey(cond)}`
}

export function encodeAnswer(cond: FactCondition, data: unknown): VocabularyAnswers {
  const key = keyOf(cond)
  return { [key]: true, [`${key}${DATA}${JSON.stringify(data)}`]: true }
}

function unseen(cond: FactCondition): never {
  throw new AppError(ErrorIds.PACK_INVALID, 'The other case facts were not loaded for this fact', {
    fact: cond.fact,
  })
}

export function decodeAnswer<T>(ctx: CaseFactContext, cond: FactCondition): T {
  const answers = new Map(Object.entries(ctx.vocabulary ?? {}))
  const key = keyOf(cond)
  if (answers.get(key) !== true) return unseen(cond)
  const prefix = `${key}${DATA}`
  const stored = [...answers.keys()].find((k) => k.startsWith(prefix))
  if (stored === undefined) return unseen(cond)
  return JSON.parse(stored.slice(prefix.length)) as T
}
