import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { Lifecycle, ProceedingClassification, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE } from './lifecycle'
import { XX_SR_CITATION } from './lifecycleRules'

export const XX_DQ_CLASSIFICATION_KEY = 'xx.disqualification'
export const XX_DQ_TYPE_KEY = 'DQ'
export const XX_DQ_PROCESS_KEY = 'xx.disqualification_process'
export const XX_DQ_STAFF_DECIDE = 'staff_decide'
export const XX_DQ_BOARD_DECIDE = 'board_decide'

const XX_DQ_CITATION = XX_SR_CITATION

export const XX_DQ_PROCESS: Lifecycle = {
  key: XX_DQ_PROCESS_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'lodged',
  states: [
    { key: 'lodged', label: 'Lodged', category: 'intake' },
    { key: 'in_review', label: 'In review', category: 'open', authority: 'land_board' },
    { key: 'approved', label: 'Approved', category: 'closed_approved', terminal: true },
    { key: 'refused', label: 'Refused', category: 'closed_denied', terminal: true },
  ],
  transitions: [
    {
      key: 'take_up',
      label: 'Take up',
      from: 'lodged',
      to: 'in_review',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    {
      key: XX_DQ_STAFF_DECIDE,
      label: 'Decide at the counter',
      from: 'in_review',
      to: { approve: 'approved', refuse: 'refused' },
      action: { type: 'staff_action', outcomes: ['approve', 'refuse'] },
      actors: ['official'],
      purpose: 'decide',
      citation: XX_DQ_CITATION,
    },
    {
      key: XX_DQ_BOARD_DECIDE,
      label: 'Decide by vote',
      from: 'in_review',
      to: { approve: 'approved', refuse: 'refused' },
      action: {
        type: 'body_vote',
        outcomes: ['approve', 'refuse'],
        bodySize: true,
        denominator: 'eligible',
        thresholds: [{ votes: 'majority_of_entire_body' }],
      },
      actors: ['land_board'],
      citation: XX_DQ_CITATION,
    },
  ],
}

export const XX_DQ_CLASSIFICATION: ProceedingClassification = {
  key: XX_DQ_CLASSIFICATION_KEY,
  label: 'Disqualification review',
  mandatoryRuleKeys: [],
  boardKind: 'land_board',
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A decision may be challenged in the Vellmora court within 30 days.',
  lifecycleKey: XX_DQ_PROCESS_KEY,
}

export const XX_DQ_TYPE: ApplicationTypeBody = {
  key: XX_DQ_TYPE_KEY,
  label: 'Disqualification review',
  prefix: 'DQ',
  classification: XX_DQ_CLASSIFICATION_KEY,
  formKey: 'bp-form',
  feeScheduleKey: 'board-fees',
  conditionLibraryKey: 'bp-conditions',
  checklistKeys: [],
  templateKeys: [],
  payTiming: 'at_intake',
  attestationText: 'I attest the information is true.',
  bindings: [],
  workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' },
}

const MANIFEST = {
  ...XX_LIFECYCLE.manifest,
  classifications: [...XX_LIFECYCLE.manifest.classifications, XX_DQ_CLASSIFICATION],
  lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), XX_DQ_PROCESS],
}

export const XX_DISQUALIFICATION: StatePack = {
  ...XX_LIFECYCLE,
  manifest: MANIFEST,
  classificationKeys: MANIFEST.classifications.map((c) => c.key),
}
