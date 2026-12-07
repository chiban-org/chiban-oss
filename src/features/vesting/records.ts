import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { applications, projects, vestingRecords } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases, linkKindOf } from '@/features/lifecycle/links/caseLinks'
import { lockCasesInIdOrder } from '@/features/lifecycle/links/prerequisite'
import type { VestingKind } from '@/features/packs/schema/vesting'
import { addDays, addMonthsClamped, type CivilDate } from '@/types/civilDate'
import { activeVesting, vestingKindOf, vestingRecordsOf } from './active'

export async function parcelOf(tx: Tx, ref: CaseRef): Promise<string | null> {
  if (ref.kind !== 'application') return null
  const [row] = await tx
    .select({ parcelId: projects.parcelId })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(applications.id, ref.id))
  return row?.parcelId ?? null
}

function termEnd(kind: VestingKind, fixedOn: CivilDate): CivilDate | null {
  if (kind.term === undefined) return null
  return kind.term.unit === 'months'
    ? addMonthsClamped(fixedOn, kind.term.value)
    : addDays(fixedOn, kind.term.value)
}

async function hasRecord(tx: Tx, ref: CaseRef, kindKey: string): Promise<boolean> {
  return (await vestingRecordsOf(tx, ref)).some((r) => r.vestingKind === kindKey)
}

export async function fixVesting(
  tx: Tx,
  ref: CaseRef,
  kind: VestingKind,
  event: { id: string; effectiveOn: CivilDate },
): Promise<void> {
  if (await hasRecord(tx, ref, kind.key)) return
  await tx.insert(vestingRecords).values({
    caseKind: ref.kind,
    caseId: ref.id,
    vestingKind: kind.key,
    fixedOn: event.effectiveOn,
    fixedByEventId: event.id,
    parcelId: await parcelOf(tx, ref),
    termEndsOn: termEnd(kind, event.effectiveOn),
  })
}

export async function endVesting(
  tx: Tx,
  ref: CaseRef,
  kindKey: string,
  event: { id: string; key: string; effectiveOn: CivilDate },
): Promise<void> {
  const open = (await vestingRecordsOf(tx, ref)).filter(
    (r) => r.vestingKind === kindKey && r.endedOn === null,
  )
  for (const record of open) {
    await tx
      .update(vestingRecords)
      .set({ endedOn: event.effectiveOn, endedByEventId: event.id, endedReason: event.key })
      .where(and(eq(vestingRecords.id, record.id), eq(vestingRecords.caseId, ref.id)))
  }
}

export async function linkVesting(
  tx: Tx,
  input: { linkKind: string; from: CaseRef; to: CaseRef; on: CivilDate },
): Promise<{ linkId: string }> {
  if (linkKindOf(input.linkKind)?.shape !== 'vests') {
    throw new AppError(ErrorIds.PACK_INVALID, 'Vesting passes only by a vests link', {
      linkKind: input.linkKind,
    })
  }
  await lockCasesInIdOrder(tx, [input.from, input.to])
  const { linkId } = await linkCases(tx, {
    linkKind: input.linkKind,
    from: input.from,
    to: input.to,
    targetTransitionId: null,
    createdOn: input.on,
  })
  const passing = (await activeVesting(tx, input.from, input.on)).filter(
    (r) => vestingKindOf(r.vestingKind)?.passesBy === input.linkKind,
  )
  for (const source of passing) {
    if (await hasRecord(tx, input.to, source.vestingKind)) continue
    await tx.insert(vestingRecords).values({
      caseKind: input.to.kind,
      caseId: input.to.id,
      vestingKind: source.vestingKind,
      fixedOn: source.fixedOn,
      fixedByEventId: source.fixedByEventId,
      sourceLinkId: linkId,
      parcelId: (await parcelOf(tx, input.to)) ?? source.parcelId,
      termEndsOn: source.termEndsOn,
    })
  }
  return { linkId }
}
