import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_RECEIPT_LEAD_KEY, XX_RECEIPT_NOTICES, xxPackWith } from './variants'

export const XX_RECEIPT_DETERMINATION_KEY = 'xx.wetland_buffer'

const RULES: PackRule[] = XX_RECEIPT_NOTICES.manifest.rules.map((r) =>
  r.key === XX_RECEIPT_LEAD_KEY && r.kind === 'clock'
    ? {
        ...r,
        length: {
          unit: 'days',
          cases: [
            {
              when: { fact: 'determination', key: XX_RECEIPT_DETERMINATION_KEY, is: true },
              value: 14,
            },
          ],
          otherwise: 7,
        },
      }
    : r,
)

export const XX_RECEIPT_LEAD_CASES: StatePack = xxPackWith({
  manifest: { rules: RULES, classifications: XX_RECEIPT_NOTICES.manifest.classifications },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
