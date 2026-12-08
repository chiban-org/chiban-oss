import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ClockRow } from '@/features/clocks/adjustClock'
import { buildTownCalendar, type TownCalendar } from '@/features/clocks/townCalendar'
import type { ClosureCalendars } from '@/features/officeClosures/movedClock'
import { ruleByKey } from '@/features/packs/loadPack'
import { packById } from '@/features/packs/registry'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const nh = packById('nh')
const manifest = PackManifestSchema.parse(nh.manifest)

export function nhClockRule(key: string): ClockRule {
  const rule = ruleByKey(manifest, key)
  if (rule.kind !== 'clock') {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'The rule is not a clock', { key })
  }
  return rule
}

export function nhClosedOn(...days: string[]): TownCalendar {
  return buildTownCalendar(
    nh,
    days.map((day) => ({
      kind: 'one_off' as const,
      closedOn: day as CivilDate,
      reason: 'Storm',
      removedOn: null,
    })),
  )
}

export function nhClosing(added: string[], already: string[] = []): ClosureCalendars {
  return { before: nhClosedOn(...already), after: nhClosedOn(...already, ...added) }
}

export function clockRow(overrides: Partial<ClockRow>): ClockRow {
  return {
    id: 'clock-1',
    caseKind: 'application',
    caseId: 'application-1',
    startedByEventSeq: null,
    ruleKey: 'nh.rtk.response',
    ruleVersion: 1,
    packVersion: '1',
    startEvent: 'records_request_received',
    startDate: '2027-07-01',
    lengthValue: 5,
    lengthUnit: 'business_days',
    countingMethod: 'stored',
    countingProfile: null,
    computedDue: '2027-07-09',
    currentDue: '2027-07-09',
    targetDue: null,
    rolledFrom: null,
    status: 'running',
    metOn: null,
    source: 'pack_rule',
    replacedDue: null,
    supersededBy: null,
    supersededReason: null,
    instanceKey: null,
    startAt: null,
    dueAt: null,
    createdAt: new Date('2027-07-01T00:00:00Z'),
    ...overrides,
  }
}

export function zbaRehearingRow(computedDue: string, currentDue: string): ClockRow {
  return clockRow({
    ruleKey: 'nh.appeal.zba_rehearing',
    startDate: '2027-01-06',
    lengthUnit: 'days',
    lengthValue: 30,
    computedDue,
    currentDue,
    status: 'running',
  })
}
