import { loadPack } from '@/features/packs/loadPack'
import type { AgencyRecipient } from '@/features/packs/schema'

export function packAgencies(): readonly AgencyRecipient[] {
  return loadPack().agencyRecipients
}

export function agencyFor(key: string): AgencyRecipient | null {
  return packAgencies().find((a) => a.key === key) ?? null
}

export function proximityAgency(): AgencyRecipient | null {
  const proximity = loadPack().rules.find((r) => r.kind === 'proximity')
  const named = proximity === undefined ? null : agencyFor(proximity.recipientRole)
  return named ?? packAgencies()[0] ?? null
}
