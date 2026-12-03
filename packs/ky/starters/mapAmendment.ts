import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { ATTESTATION_TEXT, type StarterBundle } from '@/features/packs/schema'
import type { TextTemplateBody } from '@/features/templates/templateSchema'
import { KY_CLASSIFICATIONS } from '../classifications'
import { KY_RESTRICTION_FEE_LINES } from '../restrictionFee'

export const KY_MA_CLASSIFICATION_KEY = 'ky.map_amendment'
export const KY_MA_TYPE_KEY = 'MA'

const SIGN_TEXT =
  '{{town.name}}\n\nNotice of a proposed map amendment\n\n{{application.typeLabel}} {{application.number}} asks to change the zoning map for this property: {{notice.propertyLocation}}.\n\nApplicant {{party.applicant.name}}.'

const HEARING_NOTICE_TEXT =
  '{{town.name}}\n\nNotice of {{hearing.kindPhrase}}\n\nDate of this notice: {{notice.issuedOn}}\n\nThe {{board.name}} will hold a {{hearing.kindPhrase}} on {{meeting.date}} at {{meeting.time}}, {{meeting.location}}, on {{application.typeLabel}} {{application.number}}, a proposed change to the zoning map for property located at {{notice.propertyLocation}}. Applicant {{party.applicant.name}}.'

const TEMPLATES: TextTemplateBody[] = [
  { key: 'ma-sign', label: 'Map amendment sign', kind: 'letter', body: SIGN_TEXT },
  {
    key: 'ma-hearing-notice',
    label: 'Map amendment hearing notice',
    kind: 'hearing_notice',
    body: HEARING_NOTICE_TEXT,
  },
]

const WORKFLOW: ApplicationTypeBody['workflow'] = {
  allowsDirectIssue: false,
  substeps: [
    { state: 'under_review', key: 'hearing', label: 'Hearing' },
    { state: 'under_review', key: 'tie', label: 'Tie vote' },
    { state: 'under_review', key: 'recommended', label: 'Recommended' },
    { state: 'under_review', key: 'with_legislative_body', label: 'With the legislative body' },
    { state: 'decided', key: 'adopted', label: 'Adopted' },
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
