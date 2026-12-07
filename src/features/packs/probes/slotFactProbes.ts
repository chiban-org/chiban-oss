import type { FactCondition, PackManifest } from '@/features/packs/schema'
import { conditionIssues } from '@/features/packs/schema/conditionReferences'
import { XX_PACK } from '@/test/packs/xx'
import { type FieldProbe, probe } from './probe'

type SlotFact = Extract<FactCondition, { fact: 'slot' }>

const SITES = [
  'clock.onlyWhen',
  'clock.cancelledBy.onlyWhen',
  'clock.length.cases.when',
  'gate.condition',
]

const MANIFEST: PackManifest = {
  ...XX_PACK.manifest,
  authoritySlots: [
    {
      key: 'xx.examiner',
      label: 'Hearing examiner',
      citation: {
        label: 'Vellmora Permit Act 16',
        url: 'https://laws.example/vellmora/permit-act',
      },
      boardTypes: ['review_panel'],
      boundBy: 'town',
      legalEffects: [{ key: 'recommendation', label: 'Recommendation' }],
    },
  ],
}

const EXAMINER: SlotFact = {
  fact: 'slot',
  slot: 'xx.examiner',
  boundBy: 'town',
  boardType: 'review_panel',
  legalEffect: 'recommendation',
}

const CHANGES: Record<string, (f: SlotFact) => SlotFact> = {
  slot: (f) => ({ ...f, slot: 'xx.nope' }),
  boundBy: (f) => ({ ...f, boundBy: 'agreement' }),
  boardType: (f) => ({ ...f, boardType: 'land_board' }),
  legalEffect: (f) => ({ ...f, legalEffect: 'final' }),
}

export function slotFactProbes(): Record<string, FieldProbe> {
  return Object.fromEntries(
    SITES.flatMap((site) =>
      Object.entries(CHANGES).map(([path, change]) => [
        `${site}.${path}`,
        probe<SlotFact>({
          base: () => EXAMINER,
          mutate: change,
          observe: (f) => conditionIssues('probe', f, MANIFEST),
        }),
      ]),
    ),
  )
}
