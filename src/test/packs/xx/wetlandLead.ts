import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ClockRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const WETLAND_KEY = 'xx.wetland_buffer'
export const LEAD_KEY = 'xx.zba.notice_lead'
const VARIANCE_KEY = 'xx.board_variance'

function lead(): ClockRule {
  const rule = XX_PACK.manifest.rules.find((r) => r.key === LEAD_KEY)
  if (rule?.kind !== 'clock')
    throw new AppError(ErrorIds.DB_INVARIANT, 'the lead clock is missing', { key: LEAD_KEY })
  return {
    ...rule,
    length: {
      unit: 'days',
      cases: [{ when: { fact: 'determination', key: WETLAND_KEY, is: true }, value: 23 }],
      otherwise: 7,
    },
    overridePolicy: { policy: 'fixed' },
  }
}

export function xxWetlandLeadPack(): StatePack {
  const rules: PackRule[] = XX_PACK.manifest.rules.map((r) => (r.key === LEAD_KEY ? lead() : r))
  return xxPackWith({
    manifest: {
      rules,
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === VARIANCE_KEY && c.abutters !== null
          ? {
              ...c,
              abutters: {
                ...c.abutters,
                conditionalRoles: [{ role: 'abutter_owner', when: WETLAND_KEY }],
              },
            }
          : c,
      ),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}
