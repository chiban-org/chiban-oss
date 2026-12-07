import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { type CaseTransitionRow, caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { loadPack } from '@/features/packs/loadPack'
import type { LinkKind } from '@/features/packs/schema'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'
import { memberHoldEffect } from './townReach'

export interface StandingReach {
  town: CaseRef
  kind: LinkKind
  filter: MemberFilter
  sourceOn: CivilDate
  holdKind: string | null
  placedBy: string | null
}

async function deliveredReaches(
  tx: Tx,
  town: CaseRef,
  kinds: LinkKind[],
  live: CaseTransitionRow[],
): Promise<StandingReach[]> {
  const liveIds = new Set(live.map((t) => t.id))
  const events = (await caseEventsFor(tx, town)).filter(
    (e) => e.source !== 'transition' || e.sourceId === null || liveIds.has(e.sourceId),
  )
  return kinds.flatMap((kind) => {
    const delivers = kind.delivers
    if (delivers === undefined) return []
    return events
      .filter((e) => delivers.events.includes(e.key))
      .map((e) => ({
        town,
        kind,
        filter: delivers.to,
        sourceOn: e.effectiveOn,
        holdKind: null,
        placedBy: null,
      }))
  })
}

function standingHold(live: CaseTransitionRow[], holdKind: string): CaseTransitionRow | null {
  const pack = loadPack()
  let placing: CaseTransitionRow | null = null
  for (const row of live) {
    const declared = recordedTransition(pack, row)
    const effect = declared === undefined ? null : memberHoldEffect(declared, holdKind)
    if (effect === 'place') placing = row
    if (effect === 'release') placing = null
  }
  return placing
}

function heldReaches(town: CaseRef, kinds: LinkKind[], live: CaseTransitionRow[]) {
  return kinds.flatMap((kind) =>
    (kind.holdsReach ?? []).flatMap((entry): StandingReach[] => {
      const placing = standingHold(live, entry.holdKind)
      if (placing === null) return []
      return [
        {
          town,
          kind,
          filter: entry.to,
          sourceOn: placing.effectiveOn as CivilDate,
          holdKind: entry.holdKind,
          placedBy: placing.id,
        },
      ]
    }),
  )
}

export async function standingReaches(
  tx: Tx,
  town: CaseRef,
  kinds: LinkKind[],
): Promise<StandingReach[]> {
  const live = (await caseTransitionsFor(tx, town))
    .filter((t) => t.supersededBy === null)
    .sort((a, b) => a.seq - b.seq)
  return [...(await deliveredReaches(tx, town, kinds, live)), ...heldReaches(town, kinds, live)]
}
