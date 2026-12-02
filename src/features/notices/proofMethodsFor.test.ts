import { describe, expect, it } from 'vitest'
import { proofMethodsFor } from '@/features/notices/proofMethods'

const BEFORE_SIGNS = [
  'certified_mail',
  'certificate_of_mailing',
  'other_carrier_with_evidence',
  'first_class_mail',
  'newspaper_publication',
  'posting',
  'website_posting',
]

describe('the proof methods a notice set offers', () => {
  it('keeps the seven methods in their old order for a set with no sign', () => {
    expect(proofMethodsFor(['first_class_mail', 'newspaper', 'verified_mail'])).toEqual(
      BEFORE_SIGNS,
    )
    expect(proofMethodsFor([])).toEqual(BEFORE_SIGNS)
  })

  it('appends sign posting only when the set has a sign on the property', () => {
    expect(proofMethodsFor(['newspaper', 'on_property_sign'])).toEqual([
      ...BEFORE_SIGNS,
      'sign_posting',
    ])
  })
})
