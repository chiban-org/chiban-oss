import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export function xxConditionalOwnerPack(): StatePack {
  return xxPackWith({
    manifest: {
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === 'xx.board_variance' && c.abutters !== null
          ? {
              ...c,
              abutters: {
                ...c.abutters,
                roles: ['applicant'],
                conditionalRoles: [{ role: 'abutter_owner', when: 'xx.wetland_buffer' }],
              },
            }
          : c,
      ),
    },
  })
}
