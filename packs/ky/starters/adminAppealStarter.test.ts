import { describe, expect, it } from 'vitest'
import { validateSubmission } from '@/features/forms/validateSubmission'
import { KY_PACK } from '../index'

function form(prefix: string) {
  const found = KY_PACK.starters.find((s) => s.applicationType.prefix === prefix)
  if (found === undefined) throw new Error(`no ${prefix} starter`)
  return found.form
}

const NEIGHBOR_APPEAL = {
  project_description: 'Appeal of the zoning permit for the lot next door',
  applicant_name: 'Lee Abbott',
  applicant_mailing_address: '12 Elm Street',
  appellant_interest: 'I own the adjoining lot and the permit changes its drainage',
  decision_appealed: 'Zoning permit 2027-14',
  notice_received_on: '2027-02-05',
  decision_date: '2027-02-01',
  grounds: 'The use is not permitted in the district',
}

describe('the Kentucky administrative appeal starter', () => {
  it('accepts an appeal from someone who is not the owner and brings no owner authorization', () => {
    const result = validateSubmission(form('AA'), NEIGHBOR_APPEAL, { asStaff: false })
    expect(result.ok).toBe(true)
  })

  it('asks for the appellant interest instead of the owner questions', () => {
    const keys = form('AA').fields.map((f) => f.key)
    expect(keys).toContain('appellant_interest')
    expect(keys).not.toContain('is_owner')
    expect(keys).not.toContain('owner_authorization')
  })

  it.each(['VAR', 'CU'])('the %s starter still asks for owner authorization', (prefix) => {
    expect(form(prefix).fields.map((f) => f.key)).toContain('owner_authorization')
  })
})
