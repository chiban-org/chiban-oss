import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_MAP_AMENDMENT } from './mapAmendment'
import { XX_MAP_AMENDMENT_LIFECYCLE } from './mapAmendmentLifecycle'

export const XX_VK_KEY = 'xx.version_keys'

export function xxVkStep(
  key: string,
  extra: Partial<LifecycleTransition> = {},
): LifecycleTransition {
  return {
    key,
    label: key,
    from: 'review',
    action: { type: 'staff_action' },
    actors: ['official'],
    ...extra,
  }
}

export function xxVkLifecycle(version: number, transitions: LifecycleTransition[]): Lifecycle {
  return {
    key: XX_VK_KEY,
    version,
    caseKind: 'application',
    initial: 'review',
    states: [
      { key: 'review', label: 'In review', category: 'open' },
      { key: 'done', label: 'Done', category: 'closed_approved', terminal: true },
    ],
    transitions: [...transitions, xxVkStep('finish', { to: 'done' })],
  }
}

export const XX_ADVISE = 'advise'

function renamedRecommend(t: LifecycleTransition): LifecycleTransition {
  if (t.key === 'recommend') return { ...t, key: XX_ADVISE }
  if (t.action.overrideAgainst === undefined) return t
  return { ...t, action: { ...t.action, overrideAgainst: [XX_ADVISE] } }
}

const XX_MA_V2: Lifecycle = {
  ...XX_MAP_AMENDMENT_LIFECYCLE,
  version: 2,
  transitions: XX_MAP_AMENDMENT_LIFECYCLE.transitions.map(renamedRecommend),
}

export const XX_MA_RENAMED_RECOMMEND: StatePack = {
  ...XX_MAP_AMENDMENT,
  manifest: {
    ...XX_MAP_AMENDMENT.manifest,
    lifecycles: [...(XX_MAP_AMENDMENT.manifest.lifecycles ?? []), XX_MA_V2],
  },
}
