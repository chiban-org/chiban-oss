import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { ATTESTATION_TEXT, type StarterBundle } from '@/features/packs/schema'
import { KY_CLASSIFICATIONS } from '../classifications'
import { KY_RESTRICTION_FEE_LINES } from '../restrictionFee'
import { KY_MAP_AMENDMENT_TEMPLATES } from './boards/mapAmendmentTemplates'

export const KY_MA_CLASSIFICATION_KEY = 'ky.map_amendment'
export const KY_MA_TYPE_KEY = 'MA'

const TEMPLATES = KY_MAP_AMENDMENT_TEMPLATES

const WORKFLOW: ApplicationTypeBody['workflow'] = {
  allowsDirectIssue: false,
  substeps: [
    { state: 'commission_review', key: 'hearing', label: 'Hearing', onEntry: true },
    { state: 'tied', key: 'tie', label: 'Tie vote', onEntry: true },
    { state: 'awaiting_legislative_body', key: 'recommended', label: 'Recommended', onEntry: true },
    {
      state: 'with_legislative_body',
      key: 'with_legislative_body',
      label: 'With the legislative body',
      onEntry: true,
    },
    { state: 'adopted', key: 'adopted', label: 'Adopted', onEntry: true },
  ],
  closesOn: 'final_action',
}

const BINDINGS = [
  ...(KY_CLASSIFICATIONS.find((c) => c.key === KY_MA_CLASSIFICATION_KEY)?.mandatoryRuleKeys ?? []),
]

export const KY_MAP_AMENDMENT_STARTER: StarterBundle = {
  id: 'ky.starter.map_amendment',
  version: 1,
  form: {
    key: 'ma-form',
    label: 'Map amendment application',
    fields: [
      {
        key: 'project_description',
        label: 'Project description',
        type: 'textarea',
        required: true,
      },
      { key: 'current_zone', label: 'Current zone', type: 'text', required: true },
      { key: 'requested_zone', label: 'Requested zone', type: 'text', required: true },
    ],
  },
  feeSchedule: {
    key: 'ma-fees',
    lines: [
      {
        code: 'application',
        label: 'Application fee',
        due: 'at_intake',
        expr: { op: 'flat', cents: 0 },
        townSets: true,
      },
      ...KY_RESTRICTION_FEE_LINES,
    ],
  },
  conditionLibrary: {
    key: 'ma-conditions',
    conditions: [
      {
        code: 'CONDITIONS_MET',
        text: 'Conditions of the map amendment met',
        blocksIssuance: false,
      },
    ],
  },
  checklists: [],
  templates: TEMPLATES,
  applicationType: {
    key: KY_MA_TYPE_KEY,
    label: 'Map amendment',
    prefix: KY_MA_TYPE_KEY,
    classification: KY_MA_CLASSIFICATION_KEY,
    formKey: 'ma-form',
    feeScheduleKey: 'ma-fees',
    conditionLibraryKey: 'ma-conditions',
    checklistKeys: [],
    templateKeys: TEMPLATES.map((t) => t.key),
    payTiming: 'at_intake',
    attestationText: ATTESTATION_TEXT,
    bindings: BINDINGS,
    workflow: WORKFLOW,
  },
}
