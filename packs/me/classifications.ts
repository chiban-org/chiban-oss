import {
  ME_BOARD_OF_APPEALS_KEY,
  ME_PLANNING_BOARD_KEY,
  ME_SUBDIVISION_KEY,
} from '@packs/me/lifecycles/boards'
import { ME_BUILDING_PERMIT_KEY } from '@packs/me/lifecycles/buildingPermit'
import { ME_PERMIT_KEY, ME_PLUMBING_PERMIT_KEY } from '@packs/me/lifecycles/permit'
import { BOA_APPEAL_KEYS, PB_APPEAL_KEYS } from '@packs/me/rules/appeals'
import {
  BOA_NOTICE_REQUIREMENTS,
  BOA_RULE_KEYS,
  BOA_VARIANCE_GATE_KEY,
  BOA_VARIANCE_RECORDING_KEY,
} from '@packs/me/rules/boardOfAppeals'
import { ME_CURE_CLOCK_KEY, ME_CURE_RULE_KEY, ME_PENALTY_KEY } from '@packs/me/rules/enforcement'
import {
  SITE_PLAN_NOTICE_REQUIREMENTS,
  SITE_PLAN_RULE_KEYS,
  SUBDIVISION_RULE_KEYS,
} from '@packs/me/rules/planningBoard'
import { SUBDIVISION_NOTICE_REQUIREMENTS } from '@packs/me/rules/planningBoardNotices'
import type { ProceedingClassification } from '@/features/packs/schema'

function direct(key: string, label: string, mandatoryRuleKeys: string[]): ProceedingClassification {
  return {
    key,
    label,
    mandatoryRuleKeys,
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: true,
    hearing: 'required',
    recordingRequired: false,
    appealRights: '',
  }
}

function permit(
  key: string,
  label: string,
  mandatoryRuleKeys: string[],
  lifecycleKey: string = ME_PERMIT_KEY,
): ProceedingClassification {
  return { ...direct(key, label, mandatoryRuleKeys), lifecycleKey }
}

type AbuttersSpec = NonNullable<ProceedingClassification['abutters']>

const SUBDIVISION_RECIPIENTS: Pick<AbuttersSpec, 'roles' | 'conditionalRoles'> = {
  roles: ['applicant', 'abutter_owner', 'municipal_clerk', 'municipal_reviewing_authority'],
  conditionalRoles: [{ role: 'water_supplier', when: 'me.source_water' }],
}

const SITE_PLAN_RECIPIENTS: Pick<AbuttersSpec, 'roles' | 'conditionalRoles'> = {
  roles: ['applicant', 'abutter_owner'],
  conditionalRoles: [],
}

function planningBoard(
  key: string,
  label: string,
  rules: {
    mandatory: string[]
    notices: string[]
    recipients: Pick<AbuttersSpec, 'roles' | 'conditionalRoles'>
    lifecycleKey: string
  },
): ProceedingClassification {
  return {
    key,
    label,
    mandatoryRuleKeys: rules.mandatory,
    boardKind: 'planning_board',
    abutters: {
      strategyKey: 'me.adjacent_buffer.v1',
      resolverKey: 'me.recipients.v1',
      ...rules.recipients,
    },
    noticeRequirementKeys: rules.notices,
    requiredSubsteps: [],
    directIssueAllowed: false,
    hearing: 'optional',
    recordingRequired: false,
    significanceApplies: true,
    appealRights: '',
    lifecycleKey: rules.lifecycleKey,
  }
}

const BOA_RECIPIENTS: Pick<AbuttersSpec, 'roles' | 'conditionalRoles'> = {
  roles: ['applicant', 'abutter_owner', 'planning_body', 'governing_body'],
  conditionalRoles: [],
}

function boardOfAppeals(
  key: string,
  label: string,
  recordingRequired: boolean,
): ProceedingClassification {
  return {
    key,
    label,
    mandatoryRuleKeys: [
      ...BOA_RULE_KEYS,
      ...(recordingRequired ? [BOA_VARIANCE_RECORDING_KEY] : []),
      ...BOA_APPEAL_KEYS,
    ],
    boardKind: 'zba',
    abutters: {
      strategyKey: 'me.adjacent_buffer.v1',
      resolverKey: 'me.recipients.v1',
      ...BOA_RECIPIENTS,
    },
    noticeRequirementKeys: BOA_NOTICE_REQUIREMENTS,
    requiredSubsteps: [{ state: 'under_review', key: 'hearing' }],
    directIssueAllowed: false,
    hearing: 'required',
    recordingRequired,
    appealRights: '',
    lifecycleKey: ME_BOARD_OF_APPEALS_KEY,
  }
}

function enforcement(
  key: string,
  label: string,
  mandatoryRuleKeys: string[],
): ProceedingClassification {
  return { ...direct(key, label, mandatoryRuleKeys), directIssueAllowed: false }
}

const LOCAL_PERMIT_KEYS = ['town.permit.validity', 'town.permit.expiration']
const SHORELAND_KEYS = [
  'town.slz.decision_days',
  'town.slz.decision',
  'town.slz.validity_months',
  'town.slz.expiration',
]

const CLASSIFICATIONS: ProceedingClassification[] = [
  {
    key: 'me.building_permit',
    label: 'Building permit',
    mandatoryRuleKeys: [
      'me.bp.decision',
      'me.bp.code_edition',
      'me.bp.code_edition_recorded',
      'town.bp.validity',
      'town.bp.expiration',
    ],
    boardKind: null,
    abutters: null,
    noticeRequirementKeys: [],
    requiredSubsteps: [],
    directIssueAllowed: true,
    hearing: 'required',
    recordingRequired: false,
    appealRights: '',
    lifecycleKey: ME_BUILDING_PERMIT_KEY,
  },
  permit('me.shoreland_permit', 'Shoreland permit', SHORELAND_KEYS),
  permit('me.land_use_permit', 'Land use permit', LOCAL_PERMIT_KEYS),
  permit('me.demolition_permit', 'Demolition permit', LOCAL_PERMIT_KEYS),
  permit('me.sign_permit', 'Sign permit', LOCAL_PERMIT_KEYS),
  permit(
    'me.internal_plumbing',
    'Internal plumbing permit',
    ['me.plumbing.validity'],
    ME_PLUMBING_PERMIT_KEY,
  ),
  permit(
    'me.subsurface_wastewater',
    'Subsurface wastewater permit',
    ['me.plumbing.validity', 'me.ssw.completeness'],
    ME_PLUMBING_PERMIT_KEY,
  ),
  permit(
    'me.seasonal_conversion',
    'Seasonal dwelling conversion permit',
    ['me.plumbing.validity'],
    ME_PLUMBING_PERMIT_KEY,
  ),
  planningBoard('me.pb_subdivision', 'Subdivision', {
    mandatory: [...SUBDIVISION_RULE_KEYS, ...PB_APPEAL_KEYS],
    notices: SUBDIVISION_NOTICE_REQUIREMENTS,
    recipients: SUBDIVISION_RECIPIENTS,
    lifecycleKey: ME_SUBDIVISION_KEY,
  }),
  planningBoard('me.pb_site_plan', 'Site plan review', {
    mandatory: [...SITE_PLAN_RULE_KEYS, ...PB_APPEAL_KEYS],
    notices: SITE_PLAN_NOTICE_REQUIREMENTS,
    recipients: SITE_PLAN_RECIPIENTS,
    lifecycleKey: ME_PLANNING_BOARD_KEY,
  }),
  boardOfAppeals('me.boa_variance', 'Variance', true),
  boardOfAppeals('me.boa_admin_appeal', 'Administrative appeal', false),
  enforcement('me.enforcement_land_use', 'Land use enforcement', [ME_PENALTY_KEY]),
  enforcement('me.enforcement_shoreland', 'Shoreland enforcement', [
    ME_CURE_RULE_KEY,
    ME_CURE_CLOCK_KEY,
    ME_PENALTY_KEY,
  ]),
  enforcement('me.enforcement_plumbing', 'Plumbing enforcement', [ME_PENALTY_KEY]),
]

export const ME_CLASSIFICATIONS: ProceedingClassification[] = CLASSIFICATIONS.map((c) => ({
  ...c,
  mandatoryRuleKeys: [...c.mandatoryRuleKeys, BOA_VARIANCE_GATE_KEY],
}))
