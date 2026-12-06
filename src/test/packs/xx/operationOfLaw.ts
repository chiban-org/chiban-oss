import type { OperationOfLawConsequence, SatisfiedBy, StatePack } from '@/features/packs/schema'
import { XX_CORE_VARIANT } from './coreVariant'
import { xxPackWith } from './variants'

export const XX_AUTOMATIC_KEY = 'xx.bp.decision'
export const XX_REQUEST_KEY = 'xx.zba.hearing'

export const XX_AUTOMATIC_CONSEQUENCE: OperationOfLawConsequence = {
  kind: 'by_operation_of_law',
  text: 'Failure to decide within the period is a refusal.',
  trigger: 'automatic',
  result: 'refused',
  showsOutcomeAndAppeal: true,
}

export const XX_REQUEST_CONSEQUENCE: OperationOfLawConsequence = {
  kind: 'by_operation_of_law',
  text: 'If the board does not hear the variance in time, the governing body may certify approval on request.',
  trigger: 'on_request',
  result: 'approved',
  showsOutcomeAndAppeal: false,
}

export const XX_BY_LAW_SATISFIERS: Readonly<Record<string, SatisfiedBy>> = {
  [XX_AUTOMATIC_KEY]: ['decision_notice_sent'],
  [XX_REQUEST_KEY]: ['decided', 'issued'],
}

export function withOperationOfLaw(
  consequences: Record<string, OperationOfLawConsequence>,
  satisfiers: Readonly<Record<string, SatisfiedBy>> = {},
): StatePack {
  const rules = XX_CORE_VARIANT.manifest.rules.map((r) => {
    const consequence = consequences[r.key]
    if (r.kind !== 'clock' || consequence === undefined) return r
    const satisfiedBy = satisfiers[r.key] ?? XX_BY_LAW_SATISFIERS[r.key] ?? r.satisfiedBy
    return { ...r, consequence, satisfiedBy }
  })
  return xxPackWith({
    manifest: { ...XX_CORE_VARIANT.manifest, rules },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}

export const XX_OPERATION_OF_LAW = withOperationOfLaw({
  [XX_AUTOMATIC_KEY]: XX_AUTOMATIC_CONSEQUENCE,
  [XX_REQUEST_KEY]: XX_REQUEST_CONSEQUENCE,
})
