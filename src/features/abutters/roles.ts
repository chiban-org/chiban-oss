import { z } from 'zod'
import type { DeterminationFlags } from '@/features/determinations/flags'

export const ENGINE_RECIPIENT_ROLES = [
  'applicant',
  'abutter_owner',
  'condo_association_officer',
  'mhp_owner',
  'mhp_tenant',
  'restriction_holder',
  'sealed_professional',
  'regional_planning_commission',
  'affected_municipality',
  'municipal_clerk',
  'municipal_reviewing_authority',
  'water_supplier',
  'planning_board',
  'municipal_officers',
] as const

export const RECIPIENT_ROLES = [...ENGINE_RECIPIENT_ROLES, 'nh_des'] as const

export const RecipientRoleSchema = z.enum(RECIPIENT_ROLES)
export type RecipientRole = z.infer<typeof RecipientRoleSchema>

export interface AbuttersSpec {
  strategyKey: string
  resolverKey: string
  roles: RecipientRole[]
  conditionalRoles: { role: RecipientRole; when: string }[]
}

export function recipientRolesFor(spec: AbuttersSpec, flags: DeterminationFlags): RecipientRole[] {
  const extra = spec.conditionalRoles.filter((c) => flags[c.when] === true).map((c) => c.role)
  return [...new Set([...spec.roles, ...extra])]
}
