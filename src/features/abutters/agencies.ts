import { proximityDetermination } from '@/features/determinations/declared'
import { loadPack } from '@/features/packs/loadPack'
import type { AgencyRecipient } from '@/features/packs/schema'

export function packAgencies(): readonly AgencyRecipient[] {
  return loadPack().agencyRecipients
}

export function agencyFor(key: string): AgencyRecipient | null {
  return packAgencies().find((a) => a.key === key) ?? null
}

export function proximityAgency(): AgencyRecipient | null {
  const proximity = proximityDetermination()
  const named = proximity === null ? null : agencyFor(proximity.rule.recipientRole)
  return named ?? packAgencies()[0] ?? null
}

const UNDECLARED_PROXIMITY_FT = 500

export function proximityDistanceFt(): number {
  return proximityDetermination()?.rule.distanceFt ?? UNDECLARED_PROXIMITY_FT
}
