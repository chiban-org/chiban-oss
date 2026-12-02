import type { ProceedingClassification } from '@/features/packs/schema'

const BUILDING_OFFICIAL_APPEAL =
  'A decision of the building official on this permit may be appealed to the local appeals board where the city or county has appointed one, and otherwise directly to the Department of Housing, Buildings and Construction (KRS 198B.070(3), (5)). A decision of the local appeals board may be appealed only to the Department of Housing, Buildings and Construction (KRS 198B.070(4)).'

export const KY_CLASSIFICATIONS: ProceedingClassification[] = [
  {
    key: 'ky.bp_commercial',
    label: 'Building permit',
    mandatoryRuleKeys: [],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired: false,
    appealRights: BUILDING_OFFICIAL_APPEAL,
  },
  {
    key: 'ky.bp_single_family',
    label: 'Single-family building permit',
    mandatoryRuleKeys: [],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired: false,
    appealRights: BUILDING_OFFICIAL_APPEAL,
  },
  {
    key: 'ky.boa_admin_appeal',
    label: 'Administrative appeal',
    mandatoryRuleKeys: ['ky.boa.appeal_publication_lead'],
    boardKind: 'board_of_adjustment',
    abutters: {
      strategyKey: 'ky.abutters.touching.v1',
      resolverKey: 'ky.recipients.v1',
      roles: ['applicant'],
      conditionalRoles: [],
    },
    noticeRequirementKeys: ['ky.boa.appeal_publication'],
    requiredSubsteps: [{ state: 'under_review', key: 'hearing' }],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired: false,
    appealRights:
      "Appeal to the Circuit Court of the county within 30 days after the board's vote (KRS 100.347). Since June 27, 2025 an appellant must own real property in the same zone as the subject property. The board, the owner of the subject property and the applicants are parties.",
  },
]
