import type { RecipientRole } from '@/features/abutters/roles'
import type { ProceedingClassification } from '@/features/packs/schema'
import { KY_APPEAL_RIGHTS } from './appealRights'
import { KY_ADJOINS_OTHER_JURISDICTION, KY_STATE_PLAN_REVIEW } from './determinations'
import { KY_BOARD_OF_ADJUSTMENT_KEY } from './lifecycles/boards'
import { KY_MA_LIFECYCLE_KEY } from './lifecycles/mapAmendment'
import { KY_ELECTRICAL_PERMIT_KEY, KY_PERMIT_KEY } from './lifecycles/permit'
import { KY_PLAT_KEY } from './lifecycles/plat'
import {
  KY_PERMIT_REVIEW_KEYS,
  KY_RESTRICTION_CLASSIFICATIONS,
  type RestrictionDeclaration,
} from './restrictionClassifications'
import { KY_AA_DECISION_KEY, KY_ADMIN_TO_BOA_KEY, KY_BOA_COURT_KEY } from './rules/appeals'
import {
  KY_BOA_HEARING_PUBLICATION_KEY,
  KY_BOA_PUBLICATION_KEY,
  KY_BOA_PUBLICATION_LEAD_KEY,
} from './rules/boardOfAdjustment'
import {
  KY_AA_LETTER_LEAD_KEY,
  KY_AA_LETTERS_KEY,
  KY_CU_MAIL_KEY,
  KY_CU_MAIL_LEAD_KEY,
} from './rules/boardOfAdjustmentNotices'
import { KY_PENALTY_KEY } from './rules/enforcement'
import { KY_MA_CLOCKS } from './rules/mapAmendment'
import { KY_MA_NOTICE_LEADS, KY_MA_NOTICES } from './rules/mapAmendmentNotices'
import { KY_FINAL_PLAT_CLOCK, KY_PRELIMINARY_PLAT_CLOCK } from './rules/plats'
import { KY_STATUTE_IDS, krs } from './urls'

const BUILDING_OFFICIAL_APPEAL =
  'A decision of the building official on this permit may be appealed to the local appeals board where the city or county has appointed one, and otherwise directly to the Department of Housing, Buildings and Construction (KRS 198B.070(3), (5)). A decision of the local appeals board may be appealed only to the Department of Housing, Buildings and Construction (KRS 198B.070(4)). A person or entity claiming to be injuriously affected or aggrieved by the issuance of this permit under the zoning regulation may appeal it to the Board of Adjustment within 30 days after receiving notice of the issuance (KRS 100.261, 100.271).'

const ELECTRICAL_APPEAL =
  'A decision on this electrical permit is appealed as a building code decision: the electrical inspection applies the electrical standards of the Uniform State Building Code (KRS 227.480(4)) as part of the local building inspection program (KRS 198B.060(11)). The appeal goes to the local appeals board where the city or county has appointed one, and otherwise directly to the Department of Housing, Buildings and Construction (KRS 198B.070(3), (5)). A decision of the local appeals board may be appealed only to the Department of Housing, Buildings and Construction (KRS 198B.070(4)).'

const MAP_AMENDMENT_RESTRICTION = KY_RESTRICTION_CLASSIFICATIONS['ky.map_amendment'] ?? {
  landUseRestriction: 'on_conditions',
  ruleKeys: [],
}

interface BoardOfAdjustmentShape {
  publication: string
  restriction?: RestrictionDeclaration | undefined
  ruleKeys?: readonly string[]
  noticeKeys?: readonly string[]
  roles: RecipientRole[]
  conditionalRoles?: { role: RecipientRole; when: string }[]
  certifyConditionalRecipients?: boolean
}

function boardOfAdjustment(
  key: string,
  label: string,
  shape: BoardOfAdjustmentShape,
): ProceedingClassification {
  return {
    key,
    label,
    mandatoryRuleKeys: [
      KY_BOA_PUBLICATION_LEAD_KEY,
      KY_BOA_COURT_KEY,
      ...(shape.ruleKeys ?? []),
      ...(shape.restriction?.ruleKeys ?? []),
    ],
    ...(shape.restriction === undefined
      ? {}
      : { landUseRestriction: shape.restriction.landUseRestriction }),
    boardKind: 'board_of_adjustment',
    abutters: {
      strategyKey: 'ky.abutters.touching.v1',
      resolverKey: 'ky.recipients.v1',
      roles: shape.roles,
      conditionalRoles: shape.conditionalRoles ?? [],
    },
    noticeRequirementKeys: [shape.publication, ...(shape.noticeKeys ?? [])],
    requiredSubsteps: [{ state: 'under_review', key: 'hearing' }],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired: false,
    hearingHeldOnNoticedDate: true,
    ...(shape.certifyConditionalRecipients === true ? { certifyConditionalRecipients: true } : {}),
    appealRights: KY_APPEAL_RIGHTS.board,
    lifecycleKey: KY_BOARD_OF_ADJUSTMENT_KEY,
  }
}

function plat(
  key: string,
  label: string,
  clockKey: string,
  restriction: RestrictionDeclaration | undefined,
): ProceedingClassification {
  return {
    key,
    label,
    mandatoryRuleKeys: [clockKey, 'ky.appeal.court', ...(restriction?.ruleKeys ?? [])],
    ...(restriction === undefined ? {} : { landUseRestriction: restriction.landUseRestriction }),
    ...(restriction?.restrictionExemptDetermination === undefined
      ? {}
      : { restrictionExemptDetermination: restriction.restrictionExemptDetermination }),
    boardKind: 'planning_commission',
    acceptance: 'staff',
    hearingNoticeWithoutAbutters: true,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: false,
    hearing: 'optional',
    recordingRequired: false,
    hearingHeldOnNoticedDate: true,
    appealRights: KY_APPEAL_RIGHTS.commission,
    lifecycleKey: KY_PLAT_KEY,
  }
}

export const KY_CLASSIFICATIONS: ProceedingClassification[] = [
  {
    key: 'ky.bp_commercial',
    label: 'Building permit',
    mandatoryRuleKeys: [],
    determinationKeys: [KY_STATE_PLAN_REVIEW],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: true,
    hearing: 'required',
    recordingRequired: false,
    appealRights: BUILDING_OFFICIAL_APPEAL,
    lifecycleKey: KY_PERMIT_KEY,
  },
  {
    key: 'ky.electrical',
    label: 'Electrical permit',
    mandatoryRuleKeys: [],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    counterHonoursLicenseExemption: true,
    directIssueAllowed: true,
    hearing: 'required',
    recordingRequired: false,
    appealRights: ELECTRICAL_APPEAL,
    lifecycleKey: KY_ELECTRICAL_PERMIT_KEY,
  },
  {
    key: 'ky.bp_single_family',
    label: 'Single-family building permit',
    mandatoryRuleKeys: [],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: true,
    hearing: 'required',
    recordingRequired: false,
    appealRights: BUILDING_OFFICIAL_APPEAL,
    lifecycleKey: KY_PERMIT_KEY,
  },
  boardOfAdjustment('ky.boa_variance', 'Variance', {
    publication: KY_BOA_HEARING_PUBLICATION_KEY,
    restriction: KY_RESTRICTION_CLASSIFICATIONS['ky.boa_variance'],
    roles: ['applicant'],
  }),
  boardOfAdjustment('ky.boa_conditional_use', 'Conditional use permit', {
    publication: KY_BOA_HEARING_PUBLICATION_KEY,
    restriction: KY_RESTRICTION_CLASSIFICATIONS['ky.boa_conditional_use'],
    ruleKeys: [KY_CU_MAIL_LEAD_KEY, ...KY_PERMIT_REVIEW_KEYS],
    noticeKeys: [KY_CU_MAIL_KEY],
    roles: ['applicant', 'administrative_official', 'abutter_owner', 'condo_association_officer'],
    conditionalRoles: [
      { role: 'municipal_reviewing_authority', when: KY_ADJOINS_OTHER_JURISDICTION },
    ],
    certifyConditionalRecipients: true,
  }),
  boardOfAdjustment('ky.boa_admin_appeal', 'Administrative appeal', {
    publication: KY_BOA_PUBLICATION_KEY,
    ruleKeys: [KY_AA_LETTER_LEAD_KEY, KY_AA_DECISION_KEY, KY_ADMIN_TO_BOA_KEY],
    noticeKeys: [KY_AA_LETTERS_KEY],
    roles: ['applicant', 'administrative_official'],
  }),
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
    hearingHeldOnNoticedDate: true,
    appealRights: KY_APPEAL_RIGHTS.legislative,
    lifecycleKey: KY_MA_LIFECYCLE_KEY,
  },
  plat(
    'ky.plat_preliminary',
    'Preliminary plat',
    KY_PRELIMINARY_PLAT_CLOCK,
    KY_RESTRICTION_CLASSIFICATIONS['ky.plat_preliminary'],
  ),
  plat('ky.plat_final', 'Final plat', KY_FINAL_PLAT_CLOCK, undefined),
  {
    key: 'ky.enforcement_zoning',
    label: 'Zoning enforcement',
    mandatoryRuleKeys: [KY_PENALTY_KEY],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired: false,
    appealRights: '',
  },
]
