import { loadPack } from '@/features/packs/loadPack'
import type { AuthoritySlot } from '@/features/packs/schema/slots'

export function authoritySlots(): readonly AuthoritySlot[] {
  return loadPack().authoritySlots ?? []
}

export function authoritySlotKeys(): string[] {
  return authoritySlots().map((s) => s.key)
}

export function authoritySlotOf(key: string): AuthoritySlot | undefined {
  return authoritySlots().find((s) => s.key === key)
}
