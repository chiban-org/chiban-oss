import type { PackManifest, StatePack } from '@/features/packs/schema'
import type { DerivedEvent } from '@/features/packs/schema/vocabulary/clockEvents'
import { XX_LIFECYCLE } from '../lifecycle'
import { XX_SR_DECISION_KEY } from '../lifecycleRules'
import { xxLifecycleWith } from '../lifecycleVariants'

export const XX_RECEIVED_BY_BOARD = 'xx.received_by_board'
const REVIEW_OPENED = 'xx.review_opened'
export const XX_AWAITING_BOARD = 'xx.awaiting_board'
const ACT_14 = { label: 'Vellmora Permit Act 14', url: 'https://laws.example/vellmora/14' }

export const XX_RECEIPT: DerivedEvent = {
  earliestOf: [
    { nextRegularMeeting: { boardKind: 'land_board', after: 'received' } },
    { event: 'received', offset: { unit: 'days', value: 35 } },
  ],
}

const base = XX_LIFECYCLE.manifest

export const XX_DERIVED_RECEIPT: StatePack = xxLifecycleWith(
  (lifecycle) => ({
    ...lifecycle,
    transitions: [
      ...lifecycle.transitions.map((t) =>
        t.emits === undefined ? t : { ...t, emits: t.emits.filter((e) => e !== REVIEW_OPENED) },
      ),
      {
        key: 'await_board',
        label: 'Wait for the land board',
        from: 'lodged',
        action: { type: 'staff_action' },
        actors: ['official'],
        effects: [{ type: 'place_hold', holdKind: XX_AWAITING_BOARD, target: 'self' }],
      },
    ],
  }),
  {
    rules: base.rules.map((r) =>
      r.key === XX_SR_DECISION_KEY && r.kind === 'clock'
        ? { ...r, startEvent: XX_RECEIVED_BY_BOARD }
        : r,
    ),
    events: [
      ...(base.events ?? []).filter((e) => e.key !== REVIEW_OPENED),
      {
        key: XX_RECEIVED_BY_BOARD,
        label: 'Received by the land board',
        derived: XX_RECEIPT,
      },
    ],
    holdKinds: [
      ...(base.holdKinds ?? []),
      {
        key: XX_AWAITING_BOARD,
        label: 'Awaiting the land board',
        releaseOn: { events: [XX_RECEIVED_BY_BOARD] },
      },
    ],
    disclosure: [
      {
        caseKind: 'application',
        disclosable: { fact: 'event', event: XX_RECEIVED_BY_BOARD, occurred: true },
        citation: ACT_14,
      },
    ],
  },
)

export function withDerived(key: string, derived: DerivedEvent): PackManifest {
  const manifest = XX_DERIVED_RECEIPT.manifest
  return {
    ...manifest,
    events: (manifest.events ?? []).map((e) => (e.key === key ? { ...e, derived } : e)),
  }
}
