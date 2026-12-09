import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { DEFAULTED_KEY, driftIssues, keyDrift, UNKNOWN_KEY } from './keyDrift'

const S = z.object({
  a: z.number(),
  b: z.object({ c: z.string() }).optional(),
  list: z.array(z.object({ k: z.string() })).optional(),
  d: z.string().default('x'),
  loose: z.looseObject({ type: z.string() }).optional(),
  u: z
    .union([
      z.object({ kind: z.literal('one'), p: z.number() }),
      z.object({ kind: z.literal('two'), q: z.number() }),
    ])
    .optional(),
})
const drift = (input: Record<string, unknown>) => keyDrift(input, S.parse(input))

describe('keyDrift', () => {
  it('lists keys the schema dropped, with their paths', () =>
    expect(
      drift({ a: 1, d: 'x', typo: 2, b: { c: 'x', cc: 'y' }, list: [{ k: 'v', kk: 1 }] }),
    ).toEqual({ dropped: [['typo'], ['b', 'cc'], ['list', 0, 'kk']], added: [] }))
  it('lists keys the schema added', () =>
    expect(drift({ a: 1 })).toEqual({ dropped: [], added: [['d']] }))
  it('passes a loose object whole', () =>
    expect(drift({ a: 1, d: 'x', loose: { type: 't', extra: 1 } })).toEqual({
      dropped: [],
      added: [],
    }))
  it('follows the union branch that matched', () =>
    expect(drift({ a: 1, d: 'x', u: { kind: 'two', q: 1, p: 2 } })).toEqual({
      dropped: [['u', 'p']],
      added: [],
    }))
  it('stops where a transform changed the type', () => {
    const T = z.object({ when: z.string().transform((s) => ({ iso: s })) })
    const input = { when: '2027-05-12' }
    expect(keyDrift(input, T.parse(input))).toEqual({ dropped: [], added: [] })
  })
  it('writes each drift as an issue', () =>
    expect(driftIssues({ dropped: [['typo']], added: [['d']] })).toEqual([
      { path: ['typo'], message: UNKNOWN_KEY },
      { path: ['d'], message: DEFAULTED_KEY },
    ]))
  it('words the two drift issues as the plan does', () =>
    expect([UNKNOWN_KEY, DEFAULTED_KEY]).toEqual([
      'unknown key',
      'missing; the contract defaults it, so the pack writes it',
    ]))
})
