import type { ProceedingClassification } from '@/features/packs/schema'
import { KY_RESTRICTION_CLASSIFICATIONS } from './restrictionClassifications'
import { KY_MA_CLOCKS } from './rules/mapAmendment'
import { KY_MA_NOTICE_LEADS, KY_MA_NOTICES } from './rules/mapAmendmentNotices'
import { KY_STATUTE_IDS, krs } from './urls'

const BUILDING_OFFICIAL_APPEAL =
  'A decision of the building official on this permit may be appealed to the local appeals board where the city or county has appointed one, and otherwise directly to the Department of Housing, Buildings and Construction (KRS 198B.070(3), (5)). A decision of the local appeals board may be appealed only to the Department of Housing, Buildings and Construction (KRS 198B.070(4)).'

const MAP_AMENDMENT_RESTRICTION = KY_RESTRICTION_CLASSIFICATIONS['ky.map_amendment'] ?? {
  landUseRestriction: 'on_conditions',
  ruleKeys: [],
}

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
  {
    key: 'ky.map_amendment',
    label: 'Map amendment',
    mandatoryRuleKeys: [
      ...[...KY_MA_CLOCKS, ...KY_MA_NOTICE_LEADS].map((r) => r.key),
      ...MAP_AMENDMENT_RESTRICTION.ruleKeys,
    ],
    landUseRestriction: MAP_AMENDMENT_RESTRICTION.landUseRestriction,
    boardKind: 'planning_commission',
    legislativeBoardKind: 'legislative_body',
    acceptance: 'staff',
    abutters: {
      strategyKey: 'ky.abutters.touching.v1',
      resolverKey: 'ky.recipients.v1',
      roles: ['abutter_owner', 'condo_association_officer'],
      conditionalRoles: [
        { role: 'municipal_reviewing_authority', when: 'ky.adjoins_other_jurisdiction' },
      ],
    },
    noticeRequirementKeys: KY_MA_NOTICES.map((r) => r.key),
    requiredSubsteps: [],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired: false,
    resubmissionBar: {
      appliesWhen: { option: 'map_amendment_resubmission_bar', is: true },
      months: 24,
      citation: { label: 'KRS 100.213(2)', url: krs(KY_STATUTE_IDS.krs100213) },
    },
    appealRights:
      'Appeal to the Circuit Court of the county within 30 days after the final action (KRS 100.347(3), (5)). Since June 27, 2025 only an owner of real property in the same zone as the subject property may appeal. The body that took the final action, the owner of the subject property and the applicants are parties (KRS 100.347(1) to (4), as amended by 2025 Ky. Acts ch. 83).',
  },
]
