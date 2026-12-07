import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import type { SystemActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { HoldKind } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { activeHolds, endHoldsOnClosure, releaseHold } from './caseHolds'

export const HOLD_SYSTEM_ACTOR: SystemActor = { kind: 'system', job: 'case-holds' }

export function holdKindOf(pack: Pick<Pack, 'holdKinds'>, key: string): HoldKind | null {
  return (pack.holdKinds ?? []).find((k) => k.key === key) ?? null
}

export function pausedRuleKeys(
  pack: Pick<Pack, 'clockGroups'>,
  kind: HoldKind | null,
): ReadonlySet<string> {
  if (kind === null) return new Set()
  const grouped = new Set(kind.pausesClockGroups ?? [])
  return new Set([
    ...(kind.pausesClocks ?? []),
    ...(pack.clockGroups ?? []).filter((g) => grouped.has(g.key)).flatMap((g) => g.rules),
  ])
}

async function releaseOnEvent(
  tx: Tx,
  ref: CaseRef,
  move: { event: CaseEventRow; events: readonly CaseEventRow[] },
  signal: AbortSignal,
): Promise<void> {
  const { event } = move
  const pack = loadPack()
  const held = (await activeHolds(tx, ref)).filter((h) =>
    holdKindOf(pack, h.holdKind)?.releaseOn?.events?.includes(event.key),
  )
  for (const hold of held) {
    const released = await releaseHold(
      tx,
      {
        holdId: hold.id,
        releasedOn: event.effectiveOn,
        byTransitionId: event.source === 'transition' ? event.sourceId : null,
        source: `event:${event.key}`,
        ending: { case: ref, events: move.events },
      },
      HOLD_SYSTEM_ACTOR,
      signal,
    )
    if (!released.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'A hold released by an event could not run', {
        holdId: hold.id,
        error: released.error,
      })
    }
  }
}

export async function releaseHoldsOnEvents(
  tx: Tx,
  ref: CaseRef,
  events: readonly CaseEventRow[],
  entered: StateCategory | null,
  signal: AbortSignal,
  _now: Date,
): Promise<void> {
  if (entered !== null && isTerminalCategory(entered)) {
    await endHoldsOnClosure(tx, ref, signal)
    return
  }
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    await releaseOnEvent(tx, ref, { event, events }, signal)
  }
}
