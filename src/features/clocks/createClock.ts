import type { DbOrTx, Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { boardMeetingCalendar, type MeetingCalendar } from '@/features/boards/calendar'
import type { DueResult } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { describeMeetingBound, meetingBoundTiming } from '@/features/clocks/meetingBoundTiming'
import { effectiveNoticeLeadDays } from '@/features/clocks/noticeLead'
import { timedRule } from '@/features/clocks/recurrenceRule'
import { townSettingValue } from '@/features/clocks/resolvedLength'
import {
  computeRuleDue,
  dueInputFor,
  hasLocalBound,
  type ResolvedLength,
  resolveRuleLengthIn,
} from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { settingValueForCase } from '@/features/clocks/typeScopedSetting'
import { createUndatedClock, hasNoCountedLength } from '@/features/clocks/undatedClock'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { optionUnitRule } from '@/features/lifecycle/clocks/optionUnit'
import { payloadStart } from '@/features/lifecycle/clocks/payloadLength'
import { hoursCounting, hoursDue } from '@/features/lifecycle/clocks/startMoment'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { factContextOf } from '@/features/lifecycle/facts/evaluate'
import { parcelAreaFactsOf } from '@/features/lifecycle/facts/parcelAreaFact'
import type { FactContext } from '@/features/lifecycle/facts/types'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule, StartEvent } from '@/features/packs/schema'
import { townTimeZone } from '@/features/town/timeZone'
import type { CivilDate } from '@/types/civilDate'

async function caseContextOf(
  tx: DbOrTx,
  facts: ProjectFacts,
  applicationId: string | undefined,
  signal: AbortSignal,
): Promise<CaseFactContext> {
  const ctx: CaseFactContext = factContextOf(facts)
  if (applicationId === undefined) return ctx
  const area = await parcelAreaFactsOf(tx, { kind: 'application', id: applicationId }, signal)
  return area === undefined ? ctx : { ...ctx, area }
}

export async function resolveClockLength(
  tx: DbOrTx,
  rule: ClockRule,
  facts: ProjectFacts,
  pack: Pack,
  signal: AbortSignal,
  factContext?: FactContext,
  applicationId?: string,
  on?: CivilDate,
): Promise<ResolvedLength> {
  const ctx = factContext ?? (await caseContextOf(tx, facts, applicationId, signal))
  if (!('fromSetting' in rule.length)) {
    if (!hasLocalBound(rule)) return resolveRuleLengthIn(rule, ctx, null, undefined)
    return resolveRuleLengthIn(rule, ctx, null, await townSettingValue(tx, rule.key, signal))
  }
  const setting = ruleByKey(pack, rule.length.fromSetting)
  const townValue = await settingValueForCase(
    tx,
    {
      settingKey: rule.length.fromSetting,
      scoped: rule.length.scope !== undefined,
      applicationId,
      at: on,
    },
    signal,
  )
  return resolveRuleLengthIn(rule, ctx, setting, townValue)
}

export type RecordedStartEvent = 'review_recorded' | 'restriction_amended'

export interface NewClockInput {
  owner: CaseRef
  rule: ClockRule
  facts: ProjectFacts
  event: StartEvent
  onDate: CivilDate
  pack: Pack
  calendar?: MeetingCalendar
  townCalendar?: TownCalendar
  lengthOverrideDays?: number
  recordedEvent?: RecordedStartEvent
  startedByEventSeq?: number
  factContext?: FactContext
  statedDue?: CivilDate
  startAt?: Date | null
  instanceKey?: string | null
}

async function createHoursClock(
  tx: Tx,
  input: NewClockInput,
  hours: number,
  signal: AbortSignal,
): Promise<string> {
  const { owner, rule } = input
  const timeZone = await townTimeZone(tx, signal)
  const at = { at: input.startAt ?? null, on: input.onDate }
  const { startAt, dueAt, due } = hoursDue(at, hours, timeZone, rule.direction)
  const [row] = await tx
    .insert(clocks)
    .values({
      caseKind: owner.kind,
      caseId: owner.id,
      startedByEventSeq: input.startedByEventSeq ?? null,
      ruleKey: rule.key,
      ruleVersion: rule.version,
      packVersion: input.pack.version,
      startEvent: input.recordedEvent ?? input.event,
      startDate: input.onDate,
      lengthValue: hours,
      lengthUnit: 'hours',
      countingProfile: rule.countingProfile ?? null,
      countingMethod: hoursCounting(startAt, hours, timeZone, rule.direction),
      computedDue: due,
      currentDue: due,
      rolledFrom: null,
      source: 'pack_rule',
      replacedDue: null,
      instanceKey: input.instanceKey ?? null,
      startAt,
      dueAt,
    })
    .returning({ id: clocks.id })
  return row?.id ?? ''
}

type ReadyClock = NewClockInput & { townCalendar: TownCalendar }

function undatedInput(input: ReadyClock) {
  return {
    owner: input.owner,
    rule: input.rule,
    startEvent: input.recordedEvent ?? input.event,
    onDate: input.onDate,
    pack: input.pack,
    townCalendar: input.townCalendar,
    startedByEventSeq: input.startedByEventSeq,
    statedDue: input.statedDue,
    instanceKey: input.instanceKey ?? null,
  }
}

export async function createClock(
  tx: Tx,
  input: NewClockInput,
  signal: AbortSignal,
): Promise<string> {
  const timed = timedRule(input.rule, input.recordedEvent ?? input.event)
  const townCalendar = input.townCalendar ?? (await loadTownCalendar(tx, signal))
  const chosen = await optionUnitRule(
    tx,
    timed,
    { pack: input.pack, onDate: input.onDate, startAt: input.startAt ?? null },
    signal,
  )
  const { rule, statedDue } = await payloadStart(tx, chosen, {
    onDate: input.onDate,
    startedByEventSeq: input.startedByEventSeq,
    calendar: townCalendar,
  })
  const ready = { ...input, rule, townCalendar, statedDue: statedDue ?? input.statedDue }
  if (rule.length.unit === 'hours') {
    return await createHoursClock(tx, ready, rule.length.value, signal)
  }
  if (hasNoCountedLength(rule)) return await createUndatedClock(tx, undatedInput(ready), signal)
  return await createCountedClock(tx, ready, signal)
}

async function createCountedClock(tx: Tx, input: ReadyClock, signal: AbortSignal): Promise<string> {
  const { event, onDate, pack, owner, rule, townCalendar } = input
  const applicationId = owner.kind === 'application' ? owner.id : undefined
  const resolved = await resolveClockLength(
    tx,
    rule,
    input.facts,
    pack,
    signal,
    input.factContext,
    applicationId,
    onDate,
  )
  const length: ResolvedLength =
    input.lengthOverrideDays === undefined
      ? resolved
      : { ...resolved, value: input.lengthOverrideDays, source: 'town_setting' }
  const bound = await meetingBoundTiming(
    {
      rule,
      length,
      onDate,
      pack,
      calendar: input.calendar ?? boardMeetingCalendar(tx),
      noticeLeadDays: await effectiveNoticeLeadDays(
        tx,
        rule,
        input.facts,
        pack,
        signal,
        applicationId,
        onDate,
      ),
    },
    signal,
  )
  const due: DueResult = bound ?? computeRuleDue(rule, length, onDate, townCalendar)
  const packDue = computeRuleDue(
    rule,
    { unit: length.unit, value: length.packDefault },
    onDate,
    townCalendar,
  )
  const [row] = await tx
    .insert(clocks)
    .values({
      caseKind: owner.kind,
      caseId: owner.id,
      startedByEventSeq: input.startedByEventSeq ?? null,
      ruleKey: rule.key,
      ruleVersion: rule.version,
      packVersion: pack.version,
      startEvent: input.recordedEvent ?? event,
      startDate: onDate,
      lengthValue: length.value,
      lengthUnit: length.unit,
      countingProfile: rule.countingProfile ?? null,
      countingMethod:
        bound === null
          ? describeCounting(dueInputFor(rule, length, onDate, townCalendar), due)
          : describeMeetingBound(bound, onDate, length.value),
      computedDue: due.due,
      currentDue: due.due,
      rolledFrom: due.rolledFrom,
      source: length.source,
      replacedDue: length.source === 'town_setting' ? packDue.due : null,
      instanceKey: input.instanceKey ?? null,
    })
    .returning({ id: clocks.id })
  return row?.id ?? ''
}
