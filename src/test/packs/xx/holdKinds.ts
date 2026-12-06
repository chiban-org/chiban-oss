import type { HoldKind } from '@/features/packs/schema'
import { XX_HOOK_ANSWER_KEY } from './hookKeys'

export const XX_STAY_KIND = 'xx.stay'

export const XX_HOLD_KINDS: HoldKind[] = [
  {
    key: XX_STAY_KIND,
    label: 'Stay',
    pausesClocks: [XX_HOOK_ANSWER_KEY],
    blocksMoves: ['grant'],
  },
]
