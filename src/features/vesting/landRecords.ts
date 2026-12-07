import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { vestingRecords } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { declaredVestingKinds, isActiveOn } from './active'
import { linkVesting, parcelOf } from './records'

export async function carryLandRecords(tx: Tx, ref: CaseRef, on: CivilDate): Promise<void> {
  const passesBy = new Map(
    declaredVestingKinds().flatMap((k) =>
      k.runsWithLand === true && k.passesBy !== undefined ? [[k.key, k.passesBy] as const] : [],
    ),
  )
  if (passesBy.size === 0) return
  const parcelId = await parcelOf(tx, ref)
  if (parcelId === null) return
  const originals = await tx
    .select()
    .from(vestingRecords)
    .where(
      and(
        eq(vestingRecords.parcelId, parcelId),
        inArray(vestingRecords.vestingKind, [...passesBy.keys()]),
        isNull(vestingRecords.sourceLinkId),
        isNull(vestingRecords.endedOn),
        ne(vestingRecords.caseId, ref.id),
      ),
    )
  const seen = new Set<string>()
  for (const record of originals.filter((r) => isActiveOn(r, on))) {
    const linkKind = passesBy.get(record.vestingKind)
    const pair = `${record.caseKind}:${record.caseId}:${linkKind}`
    if (linkKind === undefined || seen.has(pair)) continue
    seen.add(pair)
    await linkVesting(tx, {
      linkKind,
      from: { kind: record.caseKind, id: record.caseId },
      to: ref,
      on,
    })
  }
}
