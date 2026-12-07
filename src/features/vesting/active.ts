import { and, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { vestingRecords } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import type { SettingKind, VestingKind } from '@/features/packs/schema/vesting'
import type { CivilDate } from '@/types/civilDate'

export type VestingRecordRow = typeof vestingRecords.$inferSelect

export type VestingSpan = Pick<VestingRecordRow, 'fixedOn' | 'endedOn' | 'termEndsOn'>

export function declaredVestingKinds(): readonly VestingKind[] {
  return loadPack().vestingKinds ?? []
}

export function vestingKindOf(key: string): VestingKind | null {
  return declaredVestingKinds().find((k) => k.key === key) ?? null
}

export function isActiveOn(span: VestingSpan, on: CivilDate): boolean {
  return (
    span.fixedOn <= on &&
    (span.endedOn === null || span.endedOn > on) &&
    (span.termEndsOn === null || span.termEndsOn >= on)
  )
}

export async function vestingRecordsOf(db: DbOrTx, ref: CaseRef): Promise<VestingRecordRow[]> {
  return await db
    .select()
    .from(vestingRecords)
    .where(and(eq(vestingRecords.caseKind, ref.kind), eq(vestingRecords.caseId, ref.id)))
}

export async function activeVesting(
  db: DbOrTx,
  ref: CaseRef,
  on: CivilDate,
): Promise<VestingRecordRow[]> {
  return (await vestingRecordsOf(db, ref)).filter((r) => isActiveOn(r, on))
}

export function vests(record: VestingRecordRow, setting: SettingKind): boolean {
  if ((loadPack().neverVest ?? []).includes(setting)) return false
  return vestingKindOf(record.vestingKind)?.settings.includes(setting) ?? false
}

function declaredOrder(record: VestingRecordRow): number {
  return declaredVestingKinds().findIndex((k) => k.key === record.vestingKind)
}

function firstFixed(a: VestingRecordRow, b: VestingRecordRow): number {
  if (a.fixedOn !== b.fixedOn) return a.fixedOn < b.fixedOn ? -1 : 1
  return declaredOrder(a) - declaredOrder(b)
}

export async function vestedRecord(
  db: DbOrTx,
  ref: CaseRef,
  setting: SettingKind,
  at: CivilDate,
): Promise<VestingRecordRow | null> {
  if (declaredVestingKinds().length === 0) return null
  const vesting = (await activeVesting(db, ref, at)).filter((r) => vests(r, setting))
  return vesting.sort(firstFixed)[0] ?? null
}
