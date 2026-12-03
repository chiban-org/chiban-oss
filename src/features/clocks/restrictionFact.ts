import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { Pack } from '@/features/packs/loadPack'
import type { DecisionOutcome, LandUseRestriction } from '@/features/packs/schema'

export function imposesRestriction(
  declared: LandUseRestriction | undefined,
  outcome: DecisionOutcome,
): boolean {
  if (declared === 'on_approval') {
    return outcome === 'approved' || outcome === 'approved_with_conditions'
  }
  if (declared === 'on_conditions') return outcome === 'approved_with_conditions'
  return false
}

export function restrictionFact(
  pack: Pick<Pack, 'classifications'>,
  classificationKey: string | undefined,
  outcome: DecisionOutcome | undefined,
  determinations: ProjectFacts['determinations'],
): Pick<ProjectFacts, 'restrictionImposed'> {
  const classification = pack.classifications.find((c) => c.key === classificationKey)
  const declared = classification?.landUseRestriction
  if (declared === undefined || outcome === undefined) return {}
  const exemptKey = classification?.restrictionExemptDetermination
  const exempt = exemptKey !== undefined && determinations?.[exemptKey] === true
  return { restrictionImposed: !exempt && imposesRestriction(declared, outcome) }
}
