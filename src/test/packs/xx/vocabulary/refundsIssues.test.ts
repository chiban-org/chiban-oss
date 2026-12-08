import { describe, expect, it } from 'vitest'
import type { Lifecycle, LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { BANDS_OUT_OF_ORDER } from '@/features/packs/schema/vocabulary/refunds'
import { XX_REVIEW_PROCESS_KEY } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { issuesOf } from './helpers'
import { lateReviewRefund, XX_LATE_REVIEW, xxRefundOnAbandonPack } from './refunds'
import { XX_ESCROW, XX_ESCROW_LOW, XX_ESCROW_MOVES, XX_REVIEW_ESCROW } from './refundsEscrow'
import { XX_PAYABLE_MOVES, XX_PAYABLES } from './refundsPayables'

const AT = `Lifecycle ${XX_REVIEW_PROCESS_KEY}@1`

function withMove(
  manifest: PackManifest,
  key: string,
  patch: Partial<LifecycleTransition>,
): PackManifest {
  const change = (l: Lifecycle): Lifecycle =>
    l.key === XX_REVIEW_PROCESS_KEY
      ? { ...l, transitions: l.transitions.map((t) => (t.key === key ? { ...t, ...patch } : t)) }
      : l
  return { ...manifest, lifecycles: (manifest.lifecycles ?? []).map(change) }
}

const refunds = xxRefundOnAbandonPack().manifest
const payables = XX_PAYABLES.manifest
const escrow = XX_ESCROW.manifest
const escrowKind = escrow.escrowKinds?.[0]

describe('refunds in a pack', () => {
  it('accepts the fixture packs', () => {
    for (const m of [refunds, payables, escrow]) expect(issuesOf(m)).toEqual([])
  })

  it('refuses a refund on a clock the pack does not declare, and a refund declared twice', () =>
    expect(
      issuesOf({
        ...refunds,
        refunds: [
          lateReviewRefund('met_late'),
          { ...lateReviewRefund('met_late'), clocks: ['xx.nowhere'] },
        ],
      }),
    ).toEqual([
      `Refund ${XX_LATE_REVIEW} is declared twice.`,
      `Refund ${XX_LATE_REVIEW} names clock xx.nowhere, which the pack does not declare.`,
    ]))

  it('refuses a refund that names one fee line twice', () =>
    expect(
      issuesOf({
        ...refunds,
        refunds: [{ ...lateReviewRefund('met_late'), lines: ['base', 'base'] }],
      }),
    ).toEqual([`Refund ${XX_LATE_REVIEW} names fee line base twice in lines.`]))

  it('refuses two refunds that share some fee lines but not all', () => {
    const first = { ...lateReviewRefund('met_late'), lines: ['base', 'surcharge'] }
    const same = { ...first, key: 'xx.same_lines', lines: ['surcharge', 'base'] }
    const part = { ...first, key: 'xx.part_lines', lines: ['base'] }
    const apart = { ...first, key: 'xx.other_lines', lines: ['renewal'] }
    expect(issuesOf({ ...refunds, refunds: [first, same, apart] })).toEqual([])
    expect(issuesOf({ ...refunds, refunds: [first, part] })).toEqual([
      `Refunds ${XX_LATE_REVIEW} and xx.part_lines share some fee lines in lines but not all.`,
    ])
  })

  it('refuses a move that settles a refund the pack does not declare', () =>
    expect(
      issuesOf(
        withMove(refunds, 'abandon', { effects: [{ type: 'refund_fee', refund: 'xx.none' }] }),
      ),
    ).toEqual([`${AT} move abandon settles refund xx.none, which the pack does not declare.`]))

  it('refuses bands that do not rise', () =>
    expect(
      issuesOf({
        ...refunds,
        refunds: [
          {
            ...lateReviewRefund('met_late'),
            amount: {
              unit: 'days',
              bands: [
                { upToUnits: 9, bps: 1000 },
                { upToUnits: 5, bps: 2000 },
                { upToUnits: null, bps: 5000 },
              ],
            },
          },
        ],
      }),
    ).toContain(BANDS_OUT_OF_ORDER))
})

describe('what the town owes in a pack', () => {
  it('refuses a move that gives both an amount and a field, or a field that is not money', () => {
    const both = { type: 'town_owes', kind: 'refund', cents: 100, centsField: 'acted_on' } as const
    expect(issuesOf(withMove(payables, XX_PAYABLE_MOVES.refund, { effects: [both] }))).toEqual([
      `${AT} move ${XX_PAYABLE_MOVES.refund} must give exactly one of cents and centsField.`,
      `${AT} move ${XX_PAYABLE_MOVES.refund} reads cents from acted_on, which is not a money field of the move.`,
    ])
  })

  it('refuses a payable kind the pack does not declare, and one declared twice', () =>
    expect(
      issuesOf({
        ...payables,
        payableKinds: [
          ...(payables.payableKinds ?? []).filter((k) => k.kind !== 'penalty'),
          ...(payables.payableKinds ?? []).filter((k) => k.kind === 'refund'),
        ],
      }),
    ).toEqual([
      'Payable kind refund is declared twice.',
      `${AT} move ${XX_PAYABLE_MOVES.penalty} owes payable kind penalty, which the pack does not declare.`,
    ]))
})

describe('escrow in a pack', () => {
  it('accepts two escrow kinds that hold with the same hold kind', () => {
    if (escrowKind === undefined) throw new Error('fixture has no escrow kind')
    expect(
      issuesOf({
        ...escrow,
        escrowKinds: [escrowKind, { ...escrowKind, key: 'xx.second_escrow' }],
      }),
    ).toEqual([])
  })

  it('refuses an escrow kind with an undeclared hold and one declared twice', () => {
    if (escrowKind === undefined) throw new Error('fixture has no escrow kind')
    expect(
      issuesOf({
        ...escrow,
        escrowKinds: [
          escrowKind,
          escrowKind,
          { ...escrowKind, key: 'xx.second_escrow' },
          { ...escrowKind, key: 'xx.third_escrow', holdKind: 'xx.nowhere' },
        ],
      }),
    ).toEqual([
      `Escrow kind ${XX_REVIEW_ESCROW} is declared twice.`,
      'Escrow kind xx.third_escrow holds with xx.nowhere, which the pack does not declare.',
    ])
  })

  it('refuses an escrow move on an undeclared kind or a field that is not money', () =>
    expect(
      issuesOf(
        withMove(escrow, XX_ESCROW_MOVES.open, {
          effects: [{ type: 'open_escrow', kind: 'xx.none', initialCentsField: 'acted_on' }],
        }),
      ),
    ).toEqual([
      `${AT} move ${XX_ESCROW_MOVES.open} names escrow kind xx.none, which the pack does not declare.`,
      `${AT} move ${XX_ESCROW_MOVES.open} reads the initial deposit from acted_on, which is not a money field of the move.`,
    ]))

  it('refuses an escrow hold whose release adjusts a clock without ifOpen', () => {
    const adjust = {
      type: 'adjust_clock' as const,
      clock: XX_SR_DECISION_KEY,
      kind: 'tolling',
      days: 5,
      reason: 'The escrow was refilled.',
    }
    const releasing = (ifOpen: boolean) => ({
      ...escrow,
      holdKinds: (escrow.holdKinds ?? []).map((h) =>
        h.key === XX_ESCROW_LOW
          ? { ...h, onRelease: [ifOpen ? { ...adjust, ifOpen: true as const } : adjust] }
          : h,
      ),
    })
    expect(issuesOf(releasing(true))).toEqual([])
    expect(issuesOf(releasing(false))).toEqual([
      `Escrow kind ${XX_REVIEW_ESCROW} holds with ${XX_ESCROW_LOW}, whose release adjusts clock ${XX_SR_DECISION_KEY} without holdKinds.onRelease.ifOpen, so the escrow could not close once that clock stops.`,
    ])
  })
})
