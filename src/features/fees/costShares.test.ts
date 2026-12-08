import { describe, expect, it } from 'vitest'
import type { ConfigVersionRow } from '@/features/config/store'
import { computeFees } from '@/features/fees/computeFees'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import { vestedFeesWithShares } from '@/features/fees/vestedShares'
import {
  centsByCode,
  centsOf,
  ctx,
  FLAT,
  issues,
  line,
  schedule,
} from '@/test/packs/xx/vocabulary/feeLinesKit'

const HALF_TOWN_OF_10000 = [
  { payer: 'town', cents: 5000 },
  { payer: 'owner', cents: 5000 },
]

const HALF_TOWN = [
  { payer: 'town' as const, basisPoints: 5000 },
  { payer: 'owner' as const, basisPoints: 5000 },
]

function version(id: string, body: FeeScheduleBody): ConfigVersionRow {
  return {
    id,
    kind: 'fee_schedule',
    key: body.key,
    version: 1,
    status: 'published',
    body,
    upstreamTemplateId: null,
    upstreamTemplateVersion: null,
    rolledBackFrom: null,
    createdBy: 'u',
    createdAt: new Date('2027-01-01T00:00:00Z'),
    publishedBy: 'u',
    publishedAt: new Date('2027-01-01T12:00:00Z'),
    effectiveOn: '2027-01-01',
  }
}

describe('cost shares with a party', () => {
  it('bills the case its share and records each payer', () => {
    const r = computeFees(schedule([line('road', { op: 'flat', cents: 30001 }, HALF_TOWN)]), ctx())
    expect(centsOf(r.lines[0])).toBe(15001)
    expect(r.lines[0]).toMatchObject({
      payerShares: [
        { payer: 'town', cents: 15000 },
        { payer: 'owner', cents: 15001 },
      ],
    })
    expect(r.totalCents).toBe(15001)
  })

  it('refuses shares that do not sum to the whole', () =>
    expect(
      issues(schedule([line('road', FLAT, [{ payer: 'owner', basisPoints: 6000 }])])),
    ).toContain('Fee line road shares add up to 6000 basis points, not 10000.'))

  it('puts the odd cent on the first payer that is not the town', () => {
    const r = computeFees(
      schedule([
        line('road', { op: 'flat', cents: 10001 }, [
          { payer: 'owner', basisPoints: 3333 },
          { payer: 'agent', basisPoints: 3333 },
          { payer: 'contractor', basisPoints: 3334 },
        ]),
      ]),
      ctx(),
    )
    expect(centsOf(r.lines[0])).toBe(10001)
    expect(r.lines[0]?.payerShares).toEqual([
      { payer: 'owner', cents: 3334 },
      { payer: 'agent', cents: 3333 },
      { payer: 'contractor', cents: 3334 },
    ])
  })

  it('leaves a line without shares as it was', () => {
    const r = computeFees(schedule([line('road', FLAT)]), ctx())
    expect(r.lines[0]).not.toHaveProperty('payerShares')
    expect(issues(schedule([line('road', FLAT)]))).toEqual([])
  })

  it('reads the whole shared line from a line that refers to it', () => {
    const r = computeFees(
      schedule([
        line('base', { op: 'flat', cents: 20000 }, HALF_TOWN),
        line('surcharge', { op: 'percent_of', codes: ['base'], basisPoints: 1000 }),
      ]),
      ctx(),
    )
    expect(centsByCode(r)).toEqual([
      ['base', 10000],
      ['surcharge', 2000],
    ])
  })

  it('shares a vested line split by quantity on its final amount', () => {
    const units = (centsPerUnit: number) =>
      schedule([
        line(
          'units',
          { op: 'per_unit', source: { kind: 'count_of', what: 'dwelling_units' }, centsPerUnit },
          HALF_TOWN,
        ),
      ])
    const fees = vestedFeesWithShares(
      { split: { vested: version('v', units(1000)), current: version('c', units(1500)) } },
      ctx({ facts: { classification: null, dwellingUnits: 12, afterTheFact: false } }),
      { field: 'dwelling_units', vestedUnits: 10 },
    )
    expect(centsOf(fees.computation.lines[0])).toBe(6500)
    expect(fees.computation.lines[0]?.payerShares).toEqual([
      { payer: 'town', cents: 6500 },
      { payer: 'owner', cents: 6500 },
    ])
    expect(fees.computation.totalCents).toBe(6500)
  })

  it('bills the lower of two versions by what the case pays, each with its own shares', () => {
    const fees = vestedFeesWithShares(
      {
        lowerOf: [
          version('v', schedule([line('road', { op: 'flat', cents: 10000 }, HALF_TOWN)])),
          version('c', schedule([line('road', { op: 'flat', cents: 9000 })])),
        ],
      },
      ctx(),
      null,
    )
    expect(centsOf(fees.computation.lines[0])).toBe(5000)
    expect(fees.computation.lines[0]?.payerShares).toEqual(HALF_TOWN_OF_10000)
  })
})
