import { packRoles } from '@/features/packs/roles'
import { functionBoardLabel } from '@/features/packs/vocabulary'
import { SIGNER_ROLES, type SignerRole } from '@/features/town/profileSchema'

export function packSignerRoles(): readonly SignerRole[] {
  const plumbing = packRoles().classifications.plumbingInspectorOwns.length > 0
  return SIGNER_ROLES.filter((role) => role !== 'plumbing_inspector' || plumbing)
}

export function signerRoleLabels(): Record<SignerRole, string> {
  return {
    building_official: 'Building official',
    land_use_administrator: 'Land use administrator',
    planning_board_chair: `${functionBoardLabel('planning')} chair`,
    zba_chair: `${functionBoardLabel('appeals')} chair`,
    code_enforcement_officer: 'Code enforcement officer',
    town_clerk: 'Town clerk',
    plumbing_inspector: 'Plumbing inspector',
  }
}
