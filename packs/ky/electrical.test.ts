import { describe, expect, it } from 'vitest'
import { itemApplies } from '@/features/applications/documentChecklist'
import { validateSubmission } from '@/features/forms/validateSubmission'
import { licenseCheckApplies, licenseGateOutcome } from '@/features/licenseChecks/licenseRules'
import { gateAcceptedLicenseTypes } from '@/features/licenseChecks/packLicenses'
import { withPackForTest } from '@/features/packs/registry'
import { packStarter } from '@/test/packData'
import { KY_PACK } from './index'

const DECEASED = { field: 'license_exception', op: 'equals', value: 'contractor_death_interim' }
const OWNER = { field: 'work_by', op: 'equals', value: 'owner' }

const ELECTRICAL = packStarter(KY_PACK, 'EL')
const KY_ELECTRICAL_FIELDS = ELECTRICAL.form.fields.filter((f) => f.key !== 'description')

function documentOf(key: string) {
  const found = (ELECTRICAL.applicationType.documents ?? []).find((d) => d.key === key)
  if (found === undefined) throw new Error(`no document ${key}`)
  return found
}

const KY_ELECTRICAL_EXCEPTION_DOCUMENT = documentOf('license_exception_statement')
const KY_ELECTRICAL_BOND_INSURANCE_DOCUMENT = documentOf('deceased_contractor_bond_insurance')

function fieldOf(key: string) {
  const found = KY_ELECTRICAL_FIELDS.find((f) => f.key === key)
  if (found === undefined) throw new Error(`no field ${key}`)
  return found
}

describe('Kentucky electrical permits', () => {
  it('names the electrical permit as the trade permit', () => {
    expect(KY_PACK.manifest.roles.classifications.tradePermit).toBe('ky.electrical')
    expect(KY_PACK.manifest.classifications.find((c) => c.key === 'ky.electrical')).toMatchObject({
      boardKind: null,
      directIssueAllowed: true,
    })
  })

  it('offers the four KRS 227.480(2) exceptions only when the work is exempt', () => {
    expect(fieldOf('work_by').options).toEqual([
      { value: 'contractor', label: 'A licensed electrical contractor (KRS 227A)' },
      { value: 'owner', label: 'Work exempt from licensing under KRS 227.480(2)' },
    ])
    const exception = fieldOf('license_exception')
    expect(exception.showIf).toEqual(OWNER)
    expect(exception.requireIf).toEqual(OWNER)
    expect(exception.options?.map((o) => o.value)).toEqual([
      'homeowner_or_farmer',
      'government_work',
      'contractor_death_interim',
      'disaster_response',
    ])
    expect(exception.options?.[0]?.label).toBe(
      'A homeowner or farmer working on their own premises, or another person exempt under KRS 227A.030 or 227A.150 (KRS 227.480(2)(a))',
    )
    expect(KY_ELECTRICAL_EXCEPTION_DOCUMENT).toMatchObject({
      label: 'Statement of the exception that applies',
      requiredIf: OWNER,
    })
  })

  it('skips the license check only for exempt work', () => {
    withPackForTest(KY_PACK, () => {
      expect(
        licenseCheckApplies({ classification: 'ky.electrical', values: { work_by: 'contractor' } }),
      ).toBe(true)
      expect(
        licenseCheckApplies({ classification: 'ky.electrical', values: { work_by: 'owner' } }),
      ).toBe(false)
    })
  })

  it('lists the KRS 227A electrical license classes', () => {
    expect(KY_PACK.licenseTypes).toHaveLength(1)
    expect(KY_PACK.licenseTypes[0]).toMatchObject({ trade: 'electrical' })
    expect(KY_PACK.licenseTypes[0]?.licenses).toEqual([
      'Electrical contractor',
      'Master electrician',
      'Electrician',
    ])
    expect(KY_PACK.defaultLicenseType('EL')).toBe('Electrical contractor')
    expect(KY_PACK.defaultLicenseType('BP')).toBeNull()
    expect(KY_PACK.licenseLookup).toBeNull()
  })

  it.each([
    ['Electrical contractor', 'pass'],
    ['Master electrician', 'blocked'],
    ['Electrician', 'blocked'],
  ])('an active %s license check leaves the contractor gate %s', (licenseType, status) => {
    const outcome = withPackForTest(KY_PACK, () =>
      licenseGateOutcome(
        { result: 'active', licenseNumber: 'EC-100', licenseType, note: null },
        'EC-100',
        gateAcceptedLicenseTypes(),
      ),
    )
    expect(outcome.status).toBe(status)
  })

  it('asks the deceased contractor exception for the interim period granted (KRS 227.480(2)(c))', () => {
    const interim = fieldOf('interim_period_granted')
    expect(interim.showIf).toEqual(DECEASED)
    expect(interim.requireIf).toEqual(DECEASED)
  })

  it('requires proof of current bond and insurance for the deceased contractor exception', () => {
    expect(KY_ELECTRICAL_BOND_INSURANCE_DOCUMENT).toMatchObject({
      key: 'deceased_contractor_bond_insurance',
      requiredIf: DECEASED,
      waivable: false,
    })
  })

  it('has the counter honour the license exemptions', () => {
    expect(
      KY_PACK.manifest.classifications.find((c) => c.key === 'ky.electrical')
        ?.counterHonoursLicenseExemption,
    ).toBe(true)
  })

  it('drops the exception answers and the bond document requirement when the work goes back to a contractor', () => {
    const submitted = validateSubmission(
      { key: 'el-form', label: 'Electrical', fields: [...KY_ELECTRICAL_FIELDS] },
      {
        work_by: 'contractor',
        license_exception: 'contractor_death_interim',
        interim_period_granted: 'Granted by the city, 90 days',
      },
      { asStaff: true },
    )
    expect(submitted.ok).toBe(true)
    const values = submitted.ok ? submitted.value.values : {}
    expect(values).not.toHaveProperty('license_exception')
    expect(values).not.toHaveProperty('interim_period_granted')
    expect(itemApplies(KY_ELECTRICAL_BOND_INSURANCE_DOCUMENT, values)).toBe(false)
    expect(itemApplies(KY_ELECTRICAL_EXCEPTION_DOCUMENT, values)).toBe(false)
  })
})
