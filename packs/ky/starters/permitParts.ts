import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { DocumentItem } from '@/features/applications/documentItemSchema'
import type { ConditionLibraryBody } from '@/features/conditions/conditionSchema'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import type { FormField } from '@/features/forms/formSchema'
import type { StarterBundle } from '@/features/packs/schema'
import { ATTESTATION_TEXT } from '@/features/packs/schema'
import { KY_CLASSIFICATIONS } from '../classifications'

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
        allowsDirectIssue: true,
        reviewRequired: false,
        substeps: input.substeps,
        closesOn: input.closesOn,
      },
      documents: input.documents,
    },
  }
}
