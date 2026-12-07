import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { type DecisionFacts, startFactsFor } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { holdFactsOf } from '@/features/lifecycle/holds/caseHolds'
import { linkFactsOf } from '@/features/lifecycle/links/linkedFact'
import { clocksForCase, factClocksOf } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CaseFactContext } from './caseFacts'
import { phaseFourFactsOf } from './phaseFourFacts'

export function switchDefaults(
  switches: readonly { key: string; default: boolean }[] | undefined,
): Record<string, boolean> {
  return Object.fromEntries((switches ?? []).map((s) => [s.key, s.default]))
}

export async function loadFactContext(
  tx: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
  decisionFacts: DecisionFacts = {},
  now: Date = new Date(),
): Promise<CaseFactContext> {
  if (ref.kind !== 'application') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case kind has no fact context yet', {
      kind: ref.kind,
    })
  }
  const app = await loadApplicationContext(tx, ref.id, signal)
  if (app === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'No such case', { kind: ref.kind, id: ref.id })
  }
  const pack = loadPack()
  const events = await caseEventsFor(tx, ref)
  const clockRows = (await clocksForCase(tx, ref)).filter((c) => c.status !== 'superseded')
  return {
    facts: await startFactsFor(tx, app, pack, decisionFacts),
    events: events.map((e) => ({ key: e.key, seq: e.seq, effectiveOn: e.effectiveOn })),
    clocks: factClocksOf(clockRows),
    switches: { ...switchDefaults(pack.switches), ...app.typeBody.workflow.switches },
    today: await townToday(tx, now, signal),
    moveOn: null,
    links: await linkFactsOf(tx, ref),
    holds: await holdFactsOf(tx, ref),
    ...(await phaseFourFactsOf(tx, ref, signal)),
  }
}
