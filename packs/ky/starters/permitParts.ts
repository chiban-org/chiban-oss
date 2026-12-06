import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { DocumentItem } from '@/features/applications/documentItemSchema'
import type { ConditionLibraryBody } from '@/features/conditions/conditionSchema'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import type { FormField } from '@/features/forms/formSchema'
import type { StarterBundle } from '@/features/packs/schema'
import { ATTESTATION_TEXT } from '@/features/packs/schema'
import { KY_WORKERS_COMP_AFFIDAVIT } from '../building'
import { KY_CLASSIFICATIONS } from '../classifications'
import { KY_DIRECT_ISSUE_SWITCH } from '../switches'

export const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]

export function yesNoField(key: string, label: string): FormField {
  return { key, label, type: 'select', required: true, options: YES_NO }
}

export function doc(
  key: string,
  label: string,
  rest: Partial<Omit<DocumentItem, 'key' | 'label'>> = {},
): DocumentItem {
  return { key, label, stage: 'to_file', waivable: false, ...rest }
}

export function bindingsOf(classification: string): string[] {
  return [...(KY_CLASSIFICATIONS.find((c) => c.key === classification)?.mandatoryRuleKeys ?? [])]
}

export function setYourFeeLine(
  code: string,
  label: string,
  due: FeeScheduleBody['lines'][number]['due'],
): FeeScheduleBody['lines'][number] {
  return { code, label, due, expr: { op: 'flat', cents: 0 }, townSets: true }
}

export interface PermitStarterInput {
  id: string
  prefix: string
  slug: string
  label: string
  classification: string
  payTiming: ApplicationTypeBody['payTiming']
  allowsDirectIssue: boolean
  fields: FormField[]
  feeLines: FeeScheduleBody['lines']
  conditions: ConditionLibraryBody['conditions']
  documents: DocumentItem[]
  closesOn: ApplicationTypeBody['workflow']['closesOn']
  substeps: ApplicationTypeBody['workflow']['substeps']
}

export function permitStarter(input: PermitStarterInput): StarterBundle {
  const { prefix, slug, label } = input
  return {
    id: input.id,
    version: 1,
    form: {
      key: `${slug}-form`,
      label: `${label} application`,
      fields: [
        { key: 'description', label: 'Description of the work', type: 'textarea', required: true },
        ...input.fields,
      ],
    },
    feeSchedule: { key: `${slug}-fees`, lines: input.feeLines },
    conditionLibrary: { key: `${slug}-conditions`, conditions: input.conditions },
    checklists: [],
    templates: [],
    applicationType: {
      key: prefix,
      label,
      prefix,
      classification: input.classification,
      formKey: `${slug}-form`,
      feeScheduleKey: `${slug}-fees`,
      conditionLibraryKey: `${slug}-conditions`,
      checklistKeys: [],
      templateKeys: [],
      payTiming: input.payTiming,
      attestationText: ATTESTATION_TEXT,
      bindings: bindingsOf(input.classification),
      workflow: {
        allowsDirectIssue: input.allowsDirectIssue,
        switches: { [KY_DIRECT_ISSUE_SWITCH]: input.allowsDirectIssue },
        reviewRequired: false,
        substeps: input.substeps,
        closesOn: input.closesOn,
      },
      documents: input.documents,
    },
  }
}

export const KY_BUILDING_AFFIDAVIT_DOCUMENT = doc(
  KY_WORKERS_COMP_AFFIDAVIT.key,
  KY_WORKERS_COMP_AFFIDAVIT.label,
  { help: `Required to file the application (${KY_WORKERS_COMP_AFFIDAVIT.citation.label}).` },
)

export const KY_BUILDING_FEE_LINE = setYourFeeLine('building', 'Building permit fee', 'at_approval')

export const KY_BUILDING_CONDITIONS: ConditionLibraryBody['conditions'] = [
  { code: 'ZONING', text: 'Zoning compliance confirmed in writing', blocksIssuance: true },
]

export const KY_BUILDING_DOCUMENTS: DocumentItem[] = [
  KY_BUILDING_AFFIDAVIT_DOCUMENT,
  doc('construction_drawings', 'Construction drawings to scale', {
    help: 'Foundation, framing and each floor.',
  }),
  doc('site_plan', 'Site plan'),
]

export const KY_BUILDING_SUBSTEPS: ApplicationTypeBody['workflow']['substeps'] = [
  { state: 'under_review', key: 'plan_review', label: 'Plan review' },
  { state: 'issued', key: 'inspections', label: 'Inspections' },
  { state: 'issued', key: 'co_pending', label: 'Certificate of occupancy pending' },
]
