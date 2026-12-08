import type { DbOrTx } from '@/db/client'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { packUsesFact } from '@/features/lifecycle/vocabulary/caseFacts/packUses'
import type { TownFactCondition } from '@/features/lifecycle/vocabulary/caseFacts/townFactIssues'
import type { VocabularyAnswers } from '@/features/lifecycle/vocabulary/types'
import { getLocalOptions } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import type { TownFact } from '@/features/packs/schema'

function answerKey(fact: string, value: string): string {
  return `townFact:${fact}=${value}`
}

export function townFactAnswers(
  declared: readonly TownFact[],
  values: Readonly<Record<string, unknown>>,
): VocabularyAnswers {
  const answers: Record<string, boolean> = {}
  for (const fact of declared) {
    const value = values[fact.key]
    if (fact.choices === undefined || typeof value !== 'string') continue
    if (fact.choices.some((c) => c.key === value)) answers[answerKey(fact.key, value)] = true
  }
  return answers
}

export function townFactHolds(ctx: CaseFactContext, cond: TownFactCondition): boolean {
  return cond.in.some((value) => ctx.vocabulary?.[answerKey(cond.key, value)] === true)
}

export async function loadTownFactAnswers(
  tx: DbOrTx,
  signal: AbortSignal,
): Promise<VocabularyAnswers> {
  if (!packUsesFact('townFact')) return {}
  const options = await getLocalOptions(tx, signal)
  return townFactAnswers(loadPack().localOptions.townFacts, options.facts)
}
