import type { StatePack } from '@/features/packs/schema'
import { XX_BOARD_LIFECYCLE } from './boardLifecycle'
import { XX_PACK } from './index'
import {
  XX_BOARD_KEY,
  XX_DIRECT_ISSUE_SWITCH,
  XX_PERMIT_KEY,
  XX_PERMIT_LIFECYCLE,
} from './permitLifecycle'
import { xxPackWith } from './variants'

const LIFECYCLE_OF: Readonly<Record<string, string>> = {
  'xx.building_permit': XX_PERMIT_KEY,
  'xx.trade_permit': XX_PERMIT_KEY,
  'xx.board_variance': XX_BOARD_KEY,
}

export const XX_APP_LIFECYCLES: StatePack = xxPackWith({
  manifest: {
    classifications: XX_PACK.manifest.classifications.map((c) =>
      Object.hasOwn(LIFECYCLE_OF, c.key) ? { ...c, lifecycleKey: LIFECYCLE_OF[c.key] } : c,
    ),
    rules: XX_PACK.manifest.rules.map((r) =>
      r.key === 'xx.bp.decision' && r.kind === 'clock'
        ? { ...r, satisfiedBy: ['decided', 'issued'] }
        : r,
    ),
    lifecycles: [XX_PERMIT_LIFECYCLE, XX_BOARD_LIFECYCLE],
    lifecycleRoles: [],
    switches: [{ key: XX_DIRECT_ISSUE_SWITCH, label: 'Issue at the counter', default: false }],
  },
})
