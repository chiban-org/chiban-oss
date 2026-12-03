import { packRoles, presentKeys } from '@/features/packs/roles'

export function certificateRuleKey(): string | null {
  return packRoles().rules.restrictionCertificate
}

export function mapUpdateRuleKey(): string | null {
  return packRoles().rules.officialMapUpdate
}

export function followUpRuleKeys(): string[] {
  return presentKeys([
    packRoles().rules.restrictionCertificate,
    packRoles().rules.officialMapUpdate,
  ])
}
