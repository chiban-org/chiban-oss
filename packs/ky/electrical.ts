import type { DocumentItem } from '@/features/applications/documentItemSchema'
import type { FormField } from '@/features/forms/formSchema'

const DECEASED_CONTRACTOR = {
  field: 'license_exception',
  op: 'equals',
  value: 'contractor_death_interim',
} as const
const EXEMPT = { field: 'work_by', op: 'equals', value: 'owner' } as const

export const KY_ELECTRICAL_FIELDS: readonly FormField[] = [
  {
    key: 'work_by',
    label: 'Who is doing the work?',
    type: 'select',
    required: true,
    options: [
      { value: 'contractor', label: 'A licensed electrical contractor (KRS 227A)' },
      { value: 'owner', label: 'Work exempt from licensing under KRS 227.480(2)' },
    ],
  },
  {
    key: 'license_exception',
    label: 'Which exception applies?',
    type: 'select',
    required: false,
    showIf: EXEMPT,
    requireIf: EXEMPT,
    options: [
      {
        value: 'homeowner_or_farmer',
        label:
          'A homeowner or farmer working on their own premises, or another person exempt under KRS 227A.030 or 227A.150 (KRS 227.480(2)(a))',
      },
      { value: 'government_work', label: 'Work by the government (KRS 227.480(2)(b))' },
      {
        value: 'contractor_death_interim',
        label: "The 180 days after a licensed contractor's death (KRS 227.480(2)(c))",
      },
      { value: 'disaster_response', label: 'A disaster response business (KRS 227.480(2)(d))' },
    ],
  },
  {
    key: 'interim_period_granted',
    label: "Interim period granted to use the deceased contractor's license (KRS 227.480(2)(c))",
    help: 'Give the dates and who granted it. The interim period is up to 180 continuous calendar days.',
    type: 'text',
    required: false,
    showIf: DECEASED_CONTRACTOR,
    requireIf: DECEASED_CONTRACTOR,
  },
]

export const KY_ELECTRICAL_EXCEPTION_DOCUMENT: DocumentItem = {
  key: 'license_exception_statement',
  label: 'Statement of the exception that applies',
  stage: 'to_file',
  waivable: false,
  requiredIf: EXEMPT,
}

export const KY_ELECTRICAL_BOND_INSURANCE_DOCUMENT: DocumentItem = {
  key: 'deceased_contractor_bond_insurance',
  label: 'Proof of current bond and insurance required by KRS Chapter 227A',
  stage: 'to_file',
  waivable: false,
  requiredIf: DECEASED_CONTRACTOR,
}
