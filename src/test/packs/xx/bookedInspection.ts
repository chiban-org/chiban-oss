import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_INSPECTION_LIFECYCLES } from './inspectionLifecycle'

const renamed = (key: string) => (key === 'scheduled' ? 'booked' : key)

function booked(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    key: 'xx.booked_inspection',
    states: lifecycle.states.map((s) =>
      s.key === 'scheduled' ? { ...s, key: 'booked', label: 'Booked' } : s,
    ),
    transitions: lifecycle.transitions.map((t) => ({
      ...t,
      from: [t.from].flat().map(renamed),
      ...(typeof t.to === 'string' ? { to: renamed(t.to) } : {}),
    })),
  }
}

const INSPECTION_KEYS = new Set(XX_INSPECTION_LIFECYCLES.map((l) => l.key))

export const XX_BOOKED_INSPECTION: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    lifecycles: [
      ...(XX_PACK.manifest.lifecycles ?? []).filter((l) => !INSPECTION_KEYS.has(l.key)),
      ...XX_INSPECTION_LIFECYCLES.map(booked),
    ],
  },
}
