import type { StatePack } from '@/features/packs/schema'
import type { PackLayout } from './yaml/emitPack'

export function defaultLayout(pack: StatePack): PackLayout {
  const lifecycles = pack.manifest.lifecycles
  return {
    'manifest.rules': [{ file: 'rules.yaml', items: pack.manifest.rules }],
    'manifest.classifications': 'classifications.yaml',
    ...(lifecycles === undefined
      ? {}
      : { 'manifest.lifecycles': [{ file: 'lifecycles.yaml', items: lifecycles }] }),
    starters: [{ file: 'starters.yaml', items: pack.starters }],
    labels: 'labels.yaml',
  }
}
