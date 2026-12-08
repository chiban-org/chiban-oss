import type { DbOrTx } from '@/db/client'
import { itemisedProblem } from '@/features/lifecycle/steps/vocabulary/itemised'
import type { ProblemCopy, VocabularyMove, VocabularyProblem } from '../types'
import { earlierItems } from './earlierMove'

const NO_EARLIER = 'no_earlier_move'

export async function itemisedProblems(
  tx: DbOrTx,
  move: VocabularyMove,
): Promise<VocabularyProblem[]> {
  const out: VocabularyProblem[] = []
  for (const spec of move.transition.itemised ?? []) {
    const earlier = spec.from === undefined ? null : await earlierItems(tx, move.case, spec.from)
    if (spec.from !== undefined && earlier === null) {
      out.push({ code: NO_EARLIER, as: 'condition_unmet' })
      continue
    }
    if (move.payload === null) continue
    const code = itemisedProblem(spec, move.payload[spec.field], earlier)
    if (code !== null) out.push({ code, as: 'payload_invalid' })
  }
  return out
}

export const ITEMISED_COPY: ProblemCopy = {
  item_line_malformed:
    'Write each item on its own line as key | text, adding | citation where one is needed.',
  duplicate_item: (key) => `The item ${key} is listed more than once.`,
  citation_required: (key) => `Give the citation for the item ${key}.`,
  not_in_earlier: (key) => `${key} is not among the items of the earlier step.`,
  no_earlier_move: 'Record the earlier step this one answers first.',
}
