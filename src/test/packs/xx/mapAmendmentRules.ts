import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ProceedingClassification } from '@/features/packs/schema'
import { XX_PACK } from './index'

export const XX_MA_CLASSIFICATION_KEY = 'xx.map_amendment'
export const XX_MA_TYPE_KEY = 'MA'

const BASE_ABUTTERS = XX_PACK.manifest.classifications.find(
  (c) => c.key === 'xx.board_variance',
)?.abutters

export const XX_MA_CLASSIFICATION: ProceedingClassification = {
  key: XX_MA_CLASSIFICATION_KEY,
  label: 'Map amendment',
  mandatoryRuleKeys: [],
  boardKind: 'land_board',
  legislativeBoardKind: 'council',
  acceptance: 'staff',
  abutters: BASE_ABUTTERS ?? null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'required',
  recordingRequired: false,
  appealRights: 'A map amendment may be appealed to the Vellmora court under Permit Act 40.',
}

export const XX_MA_TYPE: ApplicationTypeBody = {
  key: XX_MA_TYPE_KEY,
  label: 'Map amendment',
  prefix: 'MA',
  classification: XX_MA_CLASSIFICATION_KEY,
  formKey: 'bp-form',
  feeScheduleKey: 'board-fees',
  conditionLibraryKey: 'bp-conditions',
  checklistKeys: [],
  templateKeys: [],
  payTiming: 'at_intake',
  attestationText: 'I attest the information is true.',
  bindings: XX_MA_CLASSIFICATION.mandatoryRuleKeys,
  workflow: {
    allowsDirectIssue: false,
    substeps: [
      { state: 'under_review', key: 'hearing', label: 'Hearing' },
      { state: 'under_review', key: 'tie', label: 'Tie vote' },
      { state: 'under_review', key: 'recommended', label: 'Recommended' },
      { state: 'under_review', key: 'with_legislative_body', label: 'With the legislative body' },
      { state: 'decided', key: 'adopted', label: 'Adopted' },
    ],
    closesOn: 'staff_closes',
  },
}
