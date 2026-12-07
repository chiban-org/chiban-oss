import { describe, expect, it } from 'vitest'
import type { ConfigVersionRow } from '@/features/config/store'
import type { FeeLineResult } from '@/features/fees/computeFees'
import type { VestingMode } from '@/features/packs/schema/vesting'
import type { CivilDate } from '@/types/civilDate'
import { lowerOfLines, lowerSetting, splitPerUnit, versionsFor } from './modes'

const d = (s: string) => s as CivilDate

function version(id: string, effectiveOn: string | null, body: unknown = {}): ConfigVersionRow {
  return {
    id,
    kind: 'fee_schedule',
    key: 'fees',
    version: 1,
    status: 'published',
    body,
    upstreamTemplateId: null,
    upstreamTemplateVersion: null,
    rolledBackFrom: null,
    createdBy: 'u',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    publishedBy: 'u',
    publishedAt: new Date('2026-12-01T12:00:00Z'),
    effectiveOn,
  }
}

const vestedEffective = (on: string) => version('vested', on)
const vested = vestedEffective('2027-01-01')
const current = version('current', '2027-06-01')

function line(code: string, cents: number): FeeLineResult {
  return {
    code,
    label: code,
    due: 'at_intake',
    amount: { value: cents, source: 'town_setting', replaced: null },
    explanation: [],
  }
}

const WINDOW_24M: VestingMode = { mode: 'window', length: { unit: 'months', value: 24 } }

describe('versionsFor', () => {
  it('uses the vested version inside its window and the current one after', () => {
    expect(
      versionsFor(WINDOW_24M, vestedEffective('2027-01-01'), current, d('2028-12-31')),
    ).toEqual({ use: vested })
    expect(
      versionsFor(WINDOW_24M, vestedEffective('2027-01-01'), current, d('2029-01-02')),
    ).toEqual({ use: current })
  })

  it('counts the last day of the window as inside it', () =>
    expect(versionsFor(WINDOW_24M, vested, current, d('2029-01-01'))).toEqual({ use: vested }))

  it('anchors the window on the publication day when the version carries no effective date', () =>
    expect(versionsFor(WINDOW_24M, version('old', null), current, d('2028-12-02'))).toEqual({
      use: current,
    }))

  it('uses the vested version as of its date', () =>
    expect(versionsFor({ mode: 'as_of' }, vested, current, d('2040-01-01'))).toEqual({
      use: vested,
    }))

  it('returns both versions for lower-of and vested quantity', () => {
    expect(versionsFor({ mode: 'lower_of' }, vested, current, d('2028-01-01'))).toEqual({
      lowerOf: [vested, current],
    })
    expect(
      versionsFor(
        { mode: 'vested_quantity', quantityField: 'units' },
        vested,
        current,
        d('2028-01-01'),
      ),
    ).toEqual({ split: { vested, current } })
  })
})

describe('fee line modes', () => {
  it('takes the lower amount per line', () =>
    expect(
      lowerOfLines(
        [line('base', 5000), line('review', 2000)],
        [line('base', 4000), line('review', 3000), line('tech', 500)],
      ),
    ).toEqual([line('base', 4000), line('review', 2000), line('tech', 500)]))

  it('keeps a line pending when either schedule cannot price it yet', () => {
    const pending: FeeLineResult = { ...line('notice', 0), amount: { pending: 'Abutter list' } }
    expect(lowerOfLines([pending], [line('notice', 100)])).toEqual([pending])
  })

  it('prices vested units at the vested schedule and the rest at the current one', () =>
    expect(
      splitPerUnit({ units: 12, vestedUnits: 10, vestedCents: 1000, currentCents: 1500 }),
    ).toBe(13000))

  it('prices fewer units than vested at the vested rate only', () =>
    expect(splitPerUnit({ units: 8, vestedUnits: 10, vestedCents: 1000, currentCents: 1500 })).toBe(
      8000,
    ))
})

describe('lowerSetting', () => {
  it('takes the setting version with the lower value', () => {
    const longer = version('longer', '2027-01-01', { value: 45 })
    const shorter = version('shorter', '2027-06-01', { value: 30 })
    expect(lowerSetting(longer, shorter)).toBe(shorter)
    expect(lowerSetting(shorter, longer)).toBe(shorter)
  })
})
