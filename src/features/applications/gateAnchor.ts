import { LICENSE_GATE_KEY } from '@/features/licenseChecks/licenseRules'
import { keyedByRole, packRoles } from '@/features/packs/roles'

function gatePanels(): ReadonlyMap<string, string> {
  const { rules, gates } = packRoles()
  return keyedByRole([
    ['fees.paid', 'fees-and-payments'],
    ['conditions.blocking_met', 'conditions'],
    ['closure.requirement_met', 'inspections'],
    ['reviews.signed_off', 'reviewers'],
    [rules.codeEditionGate, 'code-edition'],
    [rules.regionalImpactGate, 'regional-impact'],
    [rules.appealSuspension, 'appeals'],
    [rules.regionalImpactDetermination, 'board'],
    [gates.abutterListFresh, 'board'],
    ['abutters.list_issued', 'board'],
    [LICENSE_GATE_KEY, 'license-check'],
  ])
}

export function gateAnchor(key: string): string {
  return gatePanels().get(key) ?? 'requirements'
}
