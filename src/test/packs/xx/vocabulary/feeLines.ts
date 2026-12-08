import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import type { LinkKind, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '../index'
import { xxPackWith } from '../variants'

export const XX_RESUBMISSION_OF = 'xx.resubmission_of'

const RESUBMISSION_OF: LinkKind = {
  key: XX_RESUBMISSION_OF,
  label: 'Resubmission of (Vellmora Fee Act 3)',
  from: 'application',
  to: 'application',
}

export const XX_FEE_LINES_PACK: StatePack = xxPackWith({
  manifest: { linkKinds: [...(XX_PACK.manifest.linkKinds ?? []), RESUBMISSION_OF] },
})

export const XX_FEE_LINES_SCHEDULE: FeeScheduleBody = {
  key: 'bp-fees',
  lines: [
    {
      code: 'base',
      label: 'Building permit fee',
      due: 'at_approval',
      expr: { op: 'flat', cents: 20000 },
    },
    {
      code: 'surcharge',
      label: 'State surcharge (Vellmora Fee Act 2)',
      due: 'at_approval',
      expr: { op: 'percent_of', codes: ['base'], basisPoints: 150 },
    },
    {
      code: 'resubmit',
      label: 'Resubmission review (Vellmora Fee Act 3)',
      due: 'at_intake',
      expr: {
        op: 'cap_by_linked',
        link: XX_RESUBMISSION_OF,
        line: 'base',
        basisPoints: 5000,
        of: { op: 'flat', cents: 20000 },
      },
    },
  ],
}

export const XX_COST_SHARE_SCHEDULE: FeeScheduleBody = {
  key: 'bp-fees',
  lines: [
    {
      code: 'road',
      label: 'Road opening (Vellmora Fee Act 4)',
      due: 'at_approval',
      expr: { op: 'flat', cents: 30001 },
      shares: [
        { payer: 'town', basisPoints: 5000 },
        { payer: 'owner', basisPoints: 5000 },
      ],
    },
    {
      code: 'plan',
      label: 'Plan review',
      due: 'at_approval',
      expr: { op: 'flat', cents: 10000 },
      shares: [
        { payer: 'owner', basisPoints: 6000 },
        { payer: 'agent', basisPoints: 4000 },
      ],
    },
    { code: 'filing', label: 'Filing', due: 'at_approval', expr: { op: 'flat', cents: 500 } },
  ],
}
