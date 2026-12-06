import type { LifecycleTransition } from '@/features/packs/schema'
import { XX_SR_CITATION } from './lifecycleRules'

export const XX_HOOK_COURT_RULED: LifecycleTransition = {
  key: 'court_ruled',
  label: 'Reverse by recorded court ruling',
  from: 'granted',
  to: 'refused',
  action: { type: 'court_ruling', outcomes: ['reversed'] },
  actors: ['court'],
  effects: [{ type: 'supersede', transitions: ['grant'] }],
  citation: XX_SR_CITATION,
}
