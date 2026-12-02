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

export interface ProximityNotice {
  agency: AgencyRecipient
  distanceFt: number
}

export function proximityNotice(): ProximityNotice | null {
  const proximity = proximityDetermination()
  if (proximity === null) return null
  const agency = agencyFor(proximity.rule.recipientRole)
  return agency === null ? null : { agency, distanceFt: proximity.rule.distanceFt }
}
