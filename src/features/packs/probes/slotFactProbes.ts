import {
  type FactCondition,
  type GateRule,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { clockWithFactAt, type Site } from './factProbes'
import { type FieldProbe, probe } from './probe'

type SlotFact = Extract<FactCondition, { fact: 'slot' }>

const CLOCK_SITES: Site[] = ['onlyWhen', 'cancelledBy.onlyWhen', 'length.cases.when']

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

const GATE: GateRule = {
  kind: 'gate',
  key: 'xx.probe_slot_gate',
  version: 1,
  label: 'Probe slot gate',
  citation: { label: 'Vellmora Permit Act 15', url: 'https://laws.example/vellmora/permit-act' },
  gateKind: 'statutory',
  appliesTo: ['decided'],
  overridePolicy: { policy: 'fixed' },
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

function withClockFact(site: Site, fact: SlotFact): PackManifest {
  const clock = clockWithFactAt(site, fact)
  return { ...MANIFEST, rules: MANIFEST.rules.map((r) => (r.key === clock.key ? clock : r)) }
}

function withGateFact(fact: SlotFact): PackManifest {
  return { ...MANIFEST, rules: [...MANIFEST.rules, { ...GATE, condition: fact }] }
}

function manifestIssues(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

type Placer = (fact: SlotFact) => PackManifest

const PLACERS: [string, Placer][] = [
  ...CLOCK_SITES.map((site): [string, Placer] => [
    `clock.${site}`,
    (fact) => withClockFact(site, fact),
  ]),
  ['gate.condition', withGateFact],
]

export function slotFactProbes(): Record<string, FieldProbe> {
  return Object.fromEntries(
    PLACERS.flatMap(([site, place]) =>
      Object.entries(CHANGES).map(([path, change]) => [
        `${site}.${path}`,
        probe<SlotFact>({
          base: () => EXAMINER,
          mutate: change,
          observe: (f) => manifestIssues(place(f)),
        }),
      ]),
    ),
  )
}
