import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { type DecisionFacts, startFactsFor } from '@/features/clocks/startFacts'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { holdFactsOf } from '@/features/lifecycle/holds/caseHolds'
import { linkFactsOf } from '@/features/lifecycle/links/linkedFact'
import { clocksForCase, factClocksOf } from '@/features/lifecycle/store/caseClocks'
import { hasCaseTable, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { loadVocabularyFacts } from '@/features/lifecycle/vocabulary'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CaseFactContext } from './caseFacts'
import { phaseFourFactsOf } from './phaseFourFacts'

export function switchDefaults(
  switches: readonly { key: string; default: boolean }[] | undefined,
): Record<string, boolean> {
  return Object.fromEntries((switches ?? []).map((s) => [s.key, s.default]))
}

interface KindFacts {
  facts: ProjectFacts
  switches: Record<string, boolean>
}

function noSuchCase(ref: CaseRef): never {
  throw new AppError(ErrorIds.DB_INVARIANT, 'No such case', { kind: ref.kind, id: ref.id })
}

async function kindFactsOf(
  tx: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
  decisionFacts: DecisionFacts,
): Promise<KindFacts> {
  const pack = loadPack()
  const defaults = switchDefaults(pack.switches)
  if (ref.kind === 'application') {
    const app = await loadApplicationContext(tx, ref.id, signal)
    if (app === null) return noSuchCase(ref)
    return {
      facts: await startFactsFor(tx, app, pack, decisionFacts),
      switches: { ...defaults, ...app.typeBody.workflow.switches },
    }
  }
  if (!hasCaseTable(ref.kind)) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case kind has no fact context yet', {
      kind: ref.kind,
    })
  }
  if ((await loadCaseRow(tx, ref)) === null) return noSuchCase(ref)
  return {
    facts: { classification: null, dwellingUnits: null, afterTheFact: false, ...decisionFacts },
    switches: defaults,
  }
}

async function contextOf(
  tx: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
  run: { decisionFacts: DecisionFacts; now: Date; withLinkedFacts: boolean },
): Promise<CaseFactContext> {
  const kind = await kindFactsOf(tx, ref, signal, run.decisionFacts)
  const events = await caseEventsFor(tx, ref)
  const clockRows = (await clocksForCase(tx, ref)).filter((c) => c.status !== 'superseded')
  const linkedFacts = run.withLinkedFacts
    ? (other: CaseRef) =>
        contextOf(tx, other, signal, { decisionFacts: {}, now: run.now, withLinkedFacts: false })
    : null
  const base: CaseFactContext = {
    facts: kind.facts,
    events: events.map((e) => ({
      key: e.key,
      seq: e.seq,
      effectiveOn: e.effectiveOn,
      instanceKey: e.instanceKey,
    })),
    clocks: factClocksOf(clockRows),
    switches: kind.switches,
    today: await townToday(tx, run.now, signal),
    moveOn: null,
    links: await linkFactsOf(tx, ref, linkedFacts),
    holds: await holdFactsOf(tx, ref),
    ...(await phaseFourFactsOf(tx, ref, signal)),
  }
  return { ...base, vocabulary: await loadVocabularyFacts(tx, ref, base, signal) }
}

export async function loadFactContext(
  tx: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
  decisionFacts: DecisionFacts = {},
  now: Date = new Date(),
): Promise<CaseFactContext> {
  return await contextOf(tx, ref, signal, { decisionFacts, now, withLinkedFacts: true })
}
