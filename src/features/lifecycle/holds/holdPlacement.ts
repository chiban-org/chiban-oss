import { and, eq, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseHolds, clockPauses, clocks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import { loadFactContext } from '@/features/lifecycle/facts/loadContext'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadPack } from '@/features/packs/loadPack'
import type { HoldKind } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { HoldSource } from './caseHolds'
import { openEpisodeStarts } from './holdClocks'
import { runHoldEffects } from './holdEffectRun'
import { HOLD_SYSTEM_ACTOR, holdKindOf, pausedRuleKeys } from './holdKindRules'

function caseWhere(ref: CaseRef) {
  return and(eq(caseHolds.caseKind, ref.kind), eq(caseHolds.caseId, ref.id))
}

export type HoldEffectError = 'hold_effect_failed'

export interface PlaceHoldInput {
  case: CaseRef
  holdKind: string
  source: HoldSource
  placedOn: CivilDate
  byTransitionId: string | null
  actor?: AnyActor
}

async function requiresMet(
  tx: Tx,
  input: PlaceHoldInput,
  kind: HoldKind | null,
  signal: AbortSignal,
): Promise<boolean> {
  if (kind?.requires === undefined) return true
  const loaded = await loadFactContext(tx, input.case, signal)
  return evaluateCondition({ ...loaded, today: input.placedOn }, kind.requires)
}

async function pauseKindClocks(
  tx: Tx,
  input: PlaceHoldInput,
  scope: { holdId: string; rules: ReadonlySet<string> },
): Promise<void> {
  const rows = (await clocksForCase(tx, input.case)).filter((c) => scope.rules.has(c.ruleKey))
  const episodeStarts = await openEpisodeStarts(
    tx,
    rows.map((c) => c.id),
  )
  for (const clock of rows) {
    const running = clock.status === 'running' || clock.status === 'overdue'
    const episodeStart = episodeStarts.get(clock.id)
    const paused = clock.status === 'stopped' && episodeStart !== undefined
    if (!running && !paused) continue
    if (running) await tx.update(clocks).set({ status: 'stopped' }).where(eq(clocks.id, clock.id))
    const pausedOn =
      episodeStart !== undefined && compareCivil(episodeStart, input.placedOn) === -1
        ? episodeStart
        : input.placedOn
    await tx.insert(clockPauses).values({ clockId: clock.id, holdId: scope.holdId, pausedOn })
  }
}

type PlaceHoldError = 'hold_exists' | 'hold_condition_unmet' | HoldEffectError

export async function placeHold(
  tx: Tx,
  input: PlaceHoldInput,
  signal: AbortSignal,
): Promise<Result<{ holdId: string }, PlaceHoldError>> {
  return await transactionResult(tx, (sp) => placeIn(sp, input, signal))
}

async function placeIn(
  tx: Tx,
  input: PlaceHoldInput,
  signal: AbortSignal,
): Promise<Result<{ holdId: string }, PlaceHoldError>> {
  signal.throwIfAborted()
  const pack = loadPack()
  const kind = holdKindOf(pack, input.holdKind)
  const same = await tx
    .select({ id: caseHolds.id })
    .from(caseHolds)
    .where(
      and(
        caseWhere(input.case),
        eq(caseHolds.holdKind, input.holdKind),
        eq(caseHolds.sourceKind, input.source.kind),
        eq(caseHolds.sourceId, input.source.id),
        isNull(caseHolds.releasedOn),
      ),
    )
  if (same.length > 0) return err('hold_exists')
  if (!(await requiresMet(tx, input, kind, signal))) return err('hold_condition_unmet')
  const [created] = await tx
    .insert(caseHolds)
    .values({
      caseKind: input.case.kind,
      caseId: input.case.id,
      holdKind: input.holdKind,
      sourceKind: input.source.kind,
      sourceId: input.source.id,
      placedOn: input.placedOn,
      placedByTransitionId: input.byTransitionId,
    })
    .returning({ id: caseHolds.id })
  const holdId = created?.id ?? ''
  await pauseKindClocks(tx, input, { holdId, rules: pausedRuleKeys(pack, kind) })
  const placed = await runHoldEffects(
    tx,
    {
      case: input.case,
      specs: kind?.onPlace ?? [],
      on: input.placedOn,
      actor: input.actor ?? HOLD_SYSTEM_ACTOR,
      transitionId: input.byTransitionId,
    },
    signal,
  )
  return placed ? ok({ holdId }) : err('hold_effect_failed')
}
