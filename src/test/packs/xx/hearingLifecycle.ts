import type { Lifecycle } from '@/features/packs/schema'
import { XX_BOARD_LIFECYCLE } from './boardLifecycle'

export const XX_BOARD_HEARING_KEY = 'xx.board_hearing'

export const XX_BOARD_HEARING_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_LIFECYCLE,
  key: XX_BOARD_HEARING_KEY,
  transitions: XX_BOARD_LIFECYCLE.transitions.map((t) =>
    t.key === 'accept'
      ? {
          ...t,
          key: 'open_hearing',
          label: 'Open the hearing',
          action: { type: 'hearing' },
          purpose: 'open_hearing',
        }
      : t,
  ),
}
