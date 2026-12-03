import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { DocumentItem } from '@/features/applications/documentItemSchema'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import type { FormField } from '@/features/forms/formSchema'
import type { StarterBundle } from '@/features/packs/schema'
import { ATTESTATION_TEXT } from '@/features/packs/schema'
import type { TextTemplateBody } from '@/features/templates/templateSchema'
import { KY_RESTRICTION_FEE_LINES } from '../../restrictionFee'
import { bindingsOf, setYourFeeLine, YES_NO } from '../permitParts'

const NOT_THE_OWNER = { field: 'is_owner', op: 'not_equals', value: 'yes' } as const

const APPLICANT_FIELDS: FormField[] = [
  { key: 'project_description', label: 'Project description', type: 'textarea', required: true },
  { key: 'applicant_name', label: 'Applicant name', type: 'text', required: true },
  {
    key: 'applicant_mailing_address',
    label: 'Applicant mailing address',
    type: 'textarea',
    required: true,
  },
]

const OWNER_FIELDS: FormField[] = [
  {
    key: 'is_owner',
    label: 'Are you the property owner?',
    type: 'select',
    required: false,
    options: YES_NO,
  },
  {
    key: 'owner_authorization',
    label: 'The owner has authorized this application',
    type: 'checkbox',
    required: false,
    showIf: NOT_THE_OWNER,
    requireIf: NOT_THE_OWNER,
  },
]

export const KY_BOARD_OF_ADJUSTMENT_WORKFLOW = (
  closesOn: ApplicationTypeBody['workflow']['closesOn'],
): ApplicationTypeBody['workflow'] => ({
  allowsDirectIssue: false,
  substeps: [
    { state: 'submitted', key: 'filed', label: 'Filed' },
    { state: 'submitted', key: 'hearing_scheduled', label: 'Hearing set' },
    { state: 'under_review', key: 'hearing', label: 'Hearing' },
    { state: 'under_review', key: 'deliberation', label: 'Deliberation' },
  ],
  closesOn,
})

export const KY_PLANNING_COMMISSION_WORKFLOW: ApplicationTypeBody['workflow'] = {
  allowsDirectIssue: false,
  substeps: [
    { state: 'submitted', key: 'filed', label: 'Filed' },
    { state: 'under_review', key: 'commission_review', label: 'Commission review' },
  ],
  closesOn: 'staff_closes',
}

export const KY_ABUTTER_NOTICE_LINE: FeeScheduleBody['lines'][number] = {
  code: 'notice_mail',
  label: 'Mailed notice to adjoining owners',
  due: 'at_notice',
  townSets: true,
  expr: {
    op: 'per_unit',
    source: { kind: 'count_of', what: 'abutters_on_issued_list' },
    centsPerUnit: 0,
  },
}

export interface KyBoardStarterInput {
  id: string
  prefix: string
  slug: string
  label: string
  classification: string
  fields: FormField[]
  extraFeeLines?: FeeScheduleBody['lines']
  withRestrictionFees: boolean
  withOwnerAuthorization?: boolean
  workflow: ApplicationTypeBody['workflow']
  documents: DocumentItem[]
  templates?: TextTemplateBody[]
}

export function kyBoardStarter(input: KyBoardStarterInput): StarterBundle {
  const { slug, prefix, label } = input
  const templates = input.templates ?? []
  return {
    id: input.id,
    version: 1,
    form: {
      key: `${slug}-form`,
      label: `${label} application`,
      fields: [
        ...APPLICANT_FIELDS,
        ...(input.withOwnerAuthorization === false ? [] : OWNER_FIELDS),
        ...input.fields,
      ],
    },
    feeSchedule: {
      key: `${slug}-fees`,
      lines: [
        setYourFeeLine('application', 'Application fee', 'at_intake'),
        ...(input.extraFeeLines ?? []),
        ...(input.withRestrictionFees ? KY_RESTRICTION_FEE_LINES : []),
      ],
    },
    conditionLibrary: {
      key: `${slug}-conditions`,
      conditions: [
        { code: 'CONDITIONS_MET', text: 'Conditions of approval completed', blocksIssuance: false },
      ],
    },
    checklists: [],
    templates,
    applicationType: {
      key: prefix,
      label,
      prefix,
      classification: input.classification,
      formKey: `${slug}-form`,
      feeScheduleKey: `${slug}-fees`,
      conditionLibraryKey: `${slug}-conditions`,
      checklistKeys: [],
      templateKeys: templates.map((t) => t.key),
      payTiming: 'at_intake',
      attestationText: ATTESTATION_TEXT,
      bindings: bindingsOf(input.classification),
      workflow: input.workflow,
      documents: input.documents,
    },
  }
}
