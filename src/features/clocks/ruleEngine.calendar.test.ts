import { describe, expect, it } from 'vitest'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { buildTownCalendar, type OfficeClosureRecord } from '@/features/clocks/townCalendar'
import { ruleByKey } from '@/features/packs/loadPack'
import { packById } from '@/features/packs/registry'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

describe('a clock rule counts with the town calendar as of its start', () => {
  const nh = packById('nh')
  const rule = ruleByKey(nh.manifest, 'nh.appeal.zba_rehearing')
  if (rule.kind !== 'clock') throw new Error('rehearing is a clock rule')
  const due = (records: OfficeClosureRecord[]) =>
    computeRuleDue(
      rule,
      { unit: 'days', value: 30 },
      d('2027-01-06'),
      buildTownCalendar(nh, records),
    ).due
  const closure = (removedOn: string | null): OfficeClosureRecord => ({
    kind: 'one_off',
    closedOn: d('2027-02-05'),
    reason: 'Storm',
    removedOn: removedOn as CivilDate | null,
  })

  it('ends on Friday 2027-02-05 with no closures', () => {
    expect(due([])).toBe('2027-02-05')
  })

  it('rolls to Monday 2027-02-08 when the Friday is closed', () => {
    expect(due([closure(null)])).toBe('2027-02-08')
  })

  it('ignores a closure removed before the period started', () => {
    expect(due([closure('2027-01-05')])).toBe('2027-02-05')
  })

  it('keeps a closure removed on the day the period started', () => {
    expect(due([closure('2027-01-06')])).toBe('2027-02-08')
  })
})
