import { describe, expect, it } from 'vitest'
import { computeFees } from '@/features/fees/computeFees'
import { lineOrder } from '@/features/fees/lineOrder'
import {
  centsByCode,
  centsOf,
  ctx,
  issues,
  line,
  schedule,
} from '@/test/packs/xx/vocabulary/feeLinesKit'

describe('fee lines computed from other lines', () => {
  it('computes a surcharge from another line', () => {
    const body = schedule([
      line('base', { op: 'flat', cents: 20000 }),
      line('surcharge', { op: 'percent_of', codes: ['base'], basisPoints: 150 }),
    ])
    expect(centsByCode(computeFees(body, ctx()))).toEqual([
      ['base', 20000],
      ['surcharge', 300],
    ])
  })

  it('refuses a cycle', () =>
    expect(
      issues(
        schedule([line('a', { op: 'line', code: 'b' }), line('b', { op: 'line', code: 'a' })]),
      ),
    ).toContain('Fee line a refers to itself through a -> b -> a.'))

  it('refuses a line the schedule does not have', () =>
    expect(issues(schedule([line('a', { op: 'line', code: 'zz' })]))).toContain(
      'Fee line a refers to zz, which the schedule does not have.',
    ))

  it('caps a resubmission fee by the linked case', () => {
    const body = schedule([
      line('resubmit', {
        op: 'cap_by_linked',
        link: 'xx.resubmission_of',
        line: 'base',
        basisPoints: 5000,
        of: { op: 'flat', cents: 20000 },
      }),
    ])
    expect(
      centsOf(
        computeFees(body, ctx({ linkedLines: { 'xx.resubmission_of': { base: 20000 } } })).lines[0],
      ),
    ).toBe(10000)
    expect(centsOf(computeFees(body, ctx()).lines[0])).toBe(20000)
    expect(issues(body)).toEqual([])
  })

  it('prices a line before the lines that refer to it, keeping schedule order in the result', () => {
    const body = schedule([
      line('total', {
        op: 'sum',
        of: [
          { op: 'line', code: 'base' },
          { op: 'flat', cents: 5 },
        ],
      }),
      line('base', { op: 'flat', cents: 1000 }),
    ])
    expect(centsByCode(computeFees(body, ctx()))).toEqual([
      ['total', 1005],
      ['base', 1000],
    ])
  })

  it('reads a line due at another stage', () => {
    const body = schedule([
      line('base', { op: 'flat', cents: 40000 }, undefined, 'at_intake'),
      line('surcharge', { op: 'percent_of', codes: ['base'], basisPoints: 250 }),
    ])
    expect(centsByCode(computeFees(body, ctx()))).toEqual([['surcharge', 1000]])
  })

  it('prices no line of another stage that the stage does not read', () => {
    const body = schedule([
      line('base', { op: 'flat', cents: 1000 }, undefined, 'at_intake'),
      line(
        'area',
        { op: 'per_unit', source: { kind: 'field', field: 'area' }, centsPerUnit: 10 },
        undefined,
        'at_renewal',
      ),
    ])
    expect(
      centsByCode(computeFees(body, ctx({ stage: 'at_intake', values: { area: '1,200' } }))),
    ).toEqual([['base', 1000]])
  })

  it('reads the referenced line after its override and cap', () => {
    const body = schedule([
      line('base', { op: 'flat', cents: 20000 }),
      line('surcharge', { op: 'percent_of', codes: ['base'], basisPoints: 1000 }),
    ])
    const waived = computeFees(
      body,
      ctx({ overrides: [{ feeCode: 'base', kind: 'waive', amountCents: null }] }),
    )
    expect(centsByCode(waived)).toEqual([
      ['base', 0],
      ['surcharge', 0],
    ])
    const capped = computeFees(
      body,
      ctx({ caps: [{ feeCode: 'base', maxCents: 5000, citationLabel: 'Vellmora Fee Act 2' }] }),
    )
    expect(centsByCode(capped)).toEqual([
      ['base', 5000],
      ['surcharge', 500],
    ])
  })

  it('leaves a line pending while a line it reads is pending', () => {
    const body = schedule([
      line('notice', {
        op: 'per_unit',
        source: { kind: 'count_of', what: 'abutters_on_issued_list' },
        centsPerUnit: 800,
      }),
      line('surcharge', { op: 'percent_of', codes: ['notice'], basisPoints: 1000 }),
    ])
    const r = computeFees(body, ctx({ counts: { abutters: { state: 'unknown' } } }))
    expect(r.complete).toBe(false)
    expect(centsOf(r.lines[1])).toBe('Abutter list not yet issued')
  })
})

describe('lineOrder', () => {
  it('orders lines so each comes after the lines it reads', () => {
    expect(
      lineOrder([
        { code: 'c', expr: { op: 'percent_of', codes: ['a', 'b'], basisPoints: 100 } },
        { code: 'b', expr: { op: 'line', code: 'a' } },
        { code: 'a', expr: { op: 'flat', cents: 1 } },
      ]),
    ).toEqual({ ok: true, value: ['a', 'b', 'c'] })
  })

  it('reports a line that refers to itself', () =>
    expect(lineOrder([{ code: 'a', expr: { op: 'line', code: 'a' } }])).toEqual({
      ok: false,
      error: { cycle: ['a', 'a'] },
    }))
})
