export const CONSENT_QUANTIFIERS = ['all', 'any', 'none'] as const

export interface OwnerConsentCondition {
  fact: 'ownerConsent'
  quantifier: (typeof CONSENT_QUANTIFIERS)[number]
}

export function ownerConsentText(cond: OwnerConsentCondition): string {
  if (cond.quantifier === 'none') return 'no owner of the parcels consented'
  return `the owners of ${cond.quantifier === 'all' ? 'all' : 'any'} of the parcels consented`
}
