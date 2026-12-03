import { describe, expect, it } from 'vitest'
import { rolesMissingFromList } from '@/features/notices/requiredRecipients'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

const classification = {
  abutters: {
    conditionalRoles: [{ role: 'municipal_reviewing_authority', when: 'xx.adjoins' }],
  },
} as unknown as ProceedingClassification

function mailRule(onlyWhen: string | undefined): NoticeRequirementRule {
  return {
    kind: 'notice_requirement',
    stage: 'before_hearing',
    recipients: { roles: ['municipal_reviewing_authority'] },
    ...(onlyWhen === undefined ? {} : { onlyWhen }),
  } as unknown as NoticeRequirementRule
}

describe('roles missing from a recipient list', () => {
  it('counts a required recipient of a rule whose onlyWhen determination holds', () => {
    const missing = rolesMissingFromList(
      classification,
      [mailRule('xx.residential')],
      { 'xx.adjoins': true, 'xx.residential': true },
      [{ roles: ['applicant'] }],
      true,
    )
    expect(missing).toEqual(['municipal_reviewing_authority'])
  })

  it('ignores the role when the onlyWhen determination does not hold', () => {
    const missing = rolesMissingFromList(
      classification,
      [mailRule('xx.residential')],
      { 'xx.adjoins': true, 'xx.residential': false },
      [{ roles: ['applicant'] }],
      true,
    )
    expect(missing).toEqual([])
  })

  it('leaves an onlyWhen rule to the list check unless asked to count it', () => {
    const missing = rolesMissingFromList(
      classification,
      [mailRule('xx.residential')],
      { 'xx.adjoins': true, 'xx.residential': true },
      [],
    )
    expect(missing).toEqual([])
  })

  it('counts a rule without onlyWhen', () => {
    const missing = rolesMissingFromList(
      classification,
      [mailRule(undefined)],
      { 'xx.adjoins': true },
      [],
    )
    expect(missing).toEqual(['municipal_reviewing_authority'])
  })
})
