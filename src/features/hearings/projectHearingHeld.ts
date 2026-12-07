import type { Tx } from '@/db/client'
import { applicationsServedByHearing, type HearingRow } from '@/features/hearings/caseOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { matchesFilter } from '@/features/lifecycle/links/memberFilter'
import { loadPack } from '@/features/packs/loadPack'
import type { LinkKind } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const HEARING_HELD = 'hearing_held'

type Delivering = LinkKind & { delivers: NonNullable<LinkKind['delivers']> }

function heldDeliveringKinds(): Delivering[] {
  return (loadPack().linkKinds ?? []).filter(
    (k): k is Delivering => k.delivers?.events.includes(HEARING_HELD) === true,
  )
}

async function receivesHeld(
  tx: Tx,
  member: CaseRef,
  hearing: Pick<HearingRow, 'caseId'>,
  at: { heldOn: CivilDate; now: Date; signal: AbortSignal; kinds: Delivering[] },
): Promise<boolean> {
  for (const link of await linksOf(tx, member)) {
    const kind = at.kinds.find((k) => k.key === link.linkKind)
    if (kind === undefined || link.fromKind !== 'project_case' || link.fromId !== hearing.caseId) {
      continue
    }
    const options = { sourceOn: at.heldOn, now: at.now }
    if (await matchesFilter(tx, member, kind.delivers.to, link, at.signal, options)) return true
  }
  return false
}

export async function deliverHearingHeld(
  tx: Tx,
  hearing: Pick<HearingRow, 'id' | 'caseKind' | 'caseId'>,
  at: { heldOn: CivilDate; now: Date },
  signal: AbortSignal,
): Promise<void> {
  const kinds = heldDeliveringKinds()
  if (kinds.length === 0) return
  for (const id of await applicationsServedByHearing(tx, hearing)) {
    const member: CaseRef = { kind: 'application', id }
    if (!(await receivesHeld(tx, member, hearing, { ...at, signal, kinds }))) continue
    await emitCaseEvent(tx, member, HEARING_HELD, at.heldOn, signal, { now: at.now })
  }
}
