import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { CaseEventRow } from '@/features/lifecycle/store/events'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { declaredVestingKinds } from './active'
import { endVesting, fixVesting } from './records'

async function casesLinkedBy(tx: Tx, ref: CaseRef, linkKind: string): Promise<CaseRef[]> {
  return (await linksOf(tx, ref))
    .filter((l) => l.linkKind === linkKind && l.endedOn === null)
    .map((l) =>
      l.fromKind === ref.kind && l.fromId === ref.id
        ? { kind: l.toKind, id: l.toId }
        : { kind: l.fromKind, id: l.fromId },
    )
}

async function fixFor(tx: Tx, ref: CaseRef, kind: VestingKind, event: CaseEventRow) {
  for (const by of kind.fixedBy) {
    if (by.event !== event.key) continue
    const targets = by.on === 'case' ? [ref] : await casesLinkedBy(tx, ref, by.on.link)
    for (const target of targets) {
      if (target.id !== ref.id) await lockCaseRow(tx, target)
      await fixVesting(tx, target, kind, event)
    }
  }
}

export async function applyVestingEvents(
  tx: Tx,
  ref: CaseRef,
  events: readonly CaseEventRow[],
  _entered: StateCategory | null,
  _signal: AbortSignal,
  _now: Date,
): Promise<void> {
  const kinds = declaredVestingKinds()
  if (kinds.length === 0) return
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    for (const kind of kinds) {
      await fixFor(tx, ref, kind, event)
      if (kind.endedBy?.includes(event.key) === true) await endVesting(tx, ref, kind.key, event)
    }
  }
}
