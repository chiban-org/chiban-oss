import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { restrictionFact } from '@/features/clocks/restrictionFact'
import { significanceFact } from '@/features/clocks/significanceFact'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { Pack } from '@/features/packs/loadPack'

export type DecisionFacts = Pick<ProjectFacts, 'outcome' | 'decisionFiledLate' | 'finalReviewBoard'>

export async function startFactsFor(
  tx: DbOrTx,
  app: ApplicationContext,
  pack: Pack,
  decisionFacts: DecisionFacts = {},
): Promise<ProjectFacts> {
  const withDeterminations = await factsWithDeterminations(tx, app.id, app.facts)
  return {
    ...withDeterminations,
    ...(await significanceFact(tx, app.id, pack)),
    ...decisionFacts,
    ...restrictionFact(
      pack,
      app.typeBody.classification,
      decisionFacts.outcome,
      withDeterminations.determinations,
    ),
  }
}
