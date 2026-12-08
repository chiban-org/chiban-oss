import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { NO_FIXED_DATE } from '@/features/clocks/clockDue'
import { statedDateCounting } from '@/features/clocks/subjectDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { type TownTarget, townTargetOf } from '@/features/clocks/townTarget'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { Pack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { type CivilDate, daysBetween, parseCivilDate } from '@/types/civilDate'

export interface UndatedClockInput {
  owner: CaseRef
  rule: ClockRule
  startEvent: string
  onDate: CivilDate
  pack: Pack
  townCalendar: TownCalendar
  startedByEventSeq?: number
  statedDue?: CivilDate
  instanceKey?: string | null
}

export function hasNoCountedLength(rule: ClockRule): boolean {
  return rule.length.unit === 'none' || rule.length.unit === 'stated_date'
}

const UNIT_WORDS = { days: 'calendar days', business_days: 'business days' } as const

function targetCounting(target: TownTarget | null): string {
  if (target === null) return `${NO_FIXED_DATE}. The law sets no day to count to.`
  return `${NO_FIXED_DATE}. The law sets no day to count to. The town aims to act within ${target.value} ${UNIT_WORDS[target.unit]}, by ${target.due}.`
}

function statedDueOf(input: UndatedClockInput): CivilDate {
  const parsed = input.statedDue === undefined ? null : parseCivilDate(input.statedDue)
  const stated = parsed?.ok === true ? parsed.value : undefined
  if (stated === undefined || daysBetween(input.onDate, stated) < 0) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      'A stated date clock needs a stated date on or after its start',
      {
        ruleKey: input.rule.key,
        startDate: input.onDate,
      },
    )
  }
  return stated
}

async function dueShape(tx: Tx, input: UndatedClockInput, signal: AbortSignal) {
  if (input.rule.length.unit === 'stated_date') {
    const stated = statedDueOf(input)
    return {
      lengthUnit: 'stated_date' as const,
      countingMethod: statedDateCounting(stated),
      computedDue: stated,
      currentDue: stated,
      targetDue: null,
    }
  }
  const target = await townTargetOf(tx, input.rule, input.onDate, input.townCalendar, signal)
  return {
    lengthUnit: 'none' as const,
    countingMethod: targetCounting(target),
    computedDue: null,
    currentDue: null,
    targetDue: target?.due ?? null,
  }
}

export async function createUndatedClock(
  tx: Tx,
  input: UndatedClockInput,
  signal: AbortSignal,
): Promise<string> {
  const { owner, rule } = input
  const [row] = await tx
    .insert(clocks)
    .values({
      caseKind: owner.kind,
      caseId: owner.id,
      startedByEventSeq: input.startedByEventSeq ?? null,
      ruleKey: rule.key,
      ruleVersion: rule.version,
      packVersion: input.pack.version,
      startEvent: input.startEvent,
      startDate: input.onDate,
      lengthValue: null,
      countingProfile: rule.countingProfile ?? null,
      ...(await dueShape(tx, input, signal)),
      rolledFrom: null,
      source: 'pack_rule',
      replacedDue: null,
      instanceKey: input.instanceKey ?? null,
    })
    .returning({ id: clocks.id })
  return row?.id ?? ''
}
