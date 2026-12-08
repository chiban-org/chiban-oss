import { and, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { type ClockRow, recordAdjustment } from '@/features/clocks/adjustClock'
import { computeDue } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { dueInputFor, settingDefault } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { settingValueForCase } from '@/features/clocks/typeScopedSetting'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { addDays, type CivilDate, daysBetween } from '@/types/civilDate'

export const RECOMPUTE_REASON = 'Recomputed from its start with the length of the elected setting.'

type SettingLength = Extract<ClockRule['length'], { fromSetting: string }>

export function recomputedBase(
  clock: { startDate: CivilDate; countingProfile: string | null; rule: ClockRule },
  value: number,
  calendar: TownCalendar,
): { computedDue: CivilDate; rolledFrom: CivilDate | null; countingMethod: string } {
  const unit = (clock.rule.length as SettingLength).unit
  const input = dueInputFor(
    clock.rule,
    { unit, value },
    clock.startDate,
    calendar,
    clock.countingProfile,
  )
  const result = computeDue(input)
  return {
    computedDue: result.due,
    rolledFrom: result.rolledFrom,
    countingMethod: describeCounting(input, result),
  }
}

export interface RecomputeScope {
  ref: CaseRef
  on: CivilDate
  recordedBy: AnyActor
}

async function electedValue(
  tx: Tx,
  scope: RecomputeScope,
  setting: { pack: Pack; length: SettingLength },
  signal: AbortSignal,
): Promise<number> {
  const { pack, length } = setting
  const townValue = await settingValueForCase(
    tx,
    {
      settingKey: length.fromSetting,
      scoped: length.scope !== undefined,
      applicationId: scope.ref.kind === 'application' ? scope.ref.id : undefined,
      at: scope.on,
    },
    signal,
  )
  return townValue ?? settingDefault(ruleByKey(pack, length.fromSetting))
}

async function runningClocks(tx: Tx, ref: CaseRef): Promise<ClockRow[]> {
  return await tx
    .select()
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), eq(clocks.status, 'running')),
    )
    .for('update')
}

async function recomputeOne(
  tx: Tx,
  scope: RecomputeScope,
  clock: ClockRow,
  signal: AbortSignal,
): Promise<void> {
  const pack = loadPack()
  const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
  if (rule.kind !== 'clock' || !('fromSetting' in rule.length)) return
  if (clock.currentDue === null || clock.computedDue === null) return
  const value = await electedValue(tx, scope, { pack, length: rule.length }, signal)
  if (value === clock.lengthValue) return
  const calendar = await loadTownCalendar(tx, signal)
  const start = clock.startDate as CivilDate
  const base = recomputedBase({ ...clock, startDate: start, rule }, value, calendar)
  const current = clock.currentDue as CivilDate
  const newDue = addDays(base.computedDue, daysBetween(clock.computedDue as CivilDate, current))
  await tx
    .update(clocks)
    .set({ ...base, lengthValue: value })
    .where(eq(clocks.id, clock.id))
  if (newDue === current) return
  await recordAdjustment(
    tx,
    scope.recordedBy,
    clock,
    {
      kind: 'version_election',
      days: Math.abs(daysBetween(current, newDue)),
      newDue,
      reason: RECOMPUTE_REASON,
    },
    signal,
  )
}

export async function recomputeClockLengths(
  tx: Tx,
  scope: RecomputeScope,
  signal: AbortSignal,
): Promise<void> {
  for (const clock of await runningClocks(tx, scope.ref)) {
    await recomputeOne(tx, scope, clock, signal)
  }
}
