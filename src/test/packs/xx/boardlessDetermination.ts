import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_BOARDLESS_DETERMINATION_KEY = 'xx.wetland_buffer'

const RULES: PackRule[] = XX_PACK.manifest.rules.map((r) =>
  r.key === 'xx.bp.decision' && r.kind === 'clock'
    ? {
        ...r,
        length: {
          unit: 'days',
          cases: [
            {
              when: { fact: 'determination', key: XX_BOARDLESS_DETERMINATION_KEY, is: true },
              value: 45,
            },
          ],
          otherwise: 21,
        },
      }
    : r,
)

export const XX_BOARDLESS_DETERMINATION: StatePack = xxPackWith({
  manifest: { rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
