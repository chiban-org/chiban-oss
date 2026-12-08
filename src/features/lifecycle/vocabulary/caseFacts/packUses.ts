import { loadPack } from '@/features/packs/loadPack'
import { conditionsNamed } from './conditionsNamed'

const used = new WeakMap<object, Map<string, boolean>>()

export function packUsesFact(fact: string): boolean {
  const manifest = loadPack()
  const seen = used.get(manifest) ?? new Map<string, boolean>()
  used.set(manifest, seen)
  const known = seen.get(fact)
  if (known !== undefined) return known
  const uses = conditionsNamed(manifest, fact).length > 0
  seen.set(fact, uses)
  return uses
}
