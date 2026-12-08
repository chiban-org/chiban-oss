import { NH_ABUTTER_PARAMS } from '@packs/nh/abutters/params'
import { NH_BOARD_TYPES } from '@packs/nh/boardSchema'
import { NH_CASE_LINK_KINDS } from '@packs/nh/caseLinkKinds'
import { NH_CLASSIFICATIONS } from '@packs/nh/classifications'
import { NH_CODE_EDITIONS } from '@packs/nh/codeEditions'
import { NH_AGENCY_RECIPIENTS, NH_DETERMINATIONS } from '@packs/nh/determinations'
import { NH_CLOCK_GROUPS, NH_HOLD_KINDS, NH_LINK_KINDS } from '@packs/nh/holdKinds'
import { NH_APPEAL_LIFECYCLES } from '@packs/nh/lifecycles/appeals'
import {
  NH_DESIGN_REVIEW_LIFECYCLE,
  NH_PLANNING_BOARD_LIFECYCLE,
  NH_ZBA_LIFECYCLE,
} from '@packs/nh/lifecycles/boards'
import { NH_ENFORCEMENT_LIFECYCLES } from '@packs/nh/lifecycles/enforcement'
import { NH_ENFORCEMENT_APPEAL_LIFECYCLES } from '@packs/nh/lifecycles/enforcementAppeals'
import { NH_INSPECTION_LIFECYCLES } from '@packs/nh/lifecycles/inspections'
import { NH_ORDER_LIFECYCLES } from '@packs/nh/lifecycles/orders'
import { NH_BUILDING_PERMIT_LIFECYCLE, NH_PERMIT_LIFECYCLE } from '@packs/nh/lifecycles/permit'
import { NH_RECORDS_LIFECYCLES } from '@packs/nh/lifecycles/records'
import { NH_LOCAL_OPTIONS } from '@packs/nh/localOptions'
import { NH_RECORD_SERIES, RECORD_SERIES_DEFAULTS } from '@packs/nh/recordSeries'
import { NH_ROLES } from '@packs/nh/roles'
import { APPEAL_RULES } from '@packs/nh/rules/appeals'
import { BUILDING_RULES } from '@packs/nh/rules/building'
import { CODE_RULES } from '@packs/nh/rules/code'
import { DECISION_RULES } from '@packs/nh/rules/decisions'
import { ENFORCEMENT_RULES } from '@packs/nh/rules/enforcement'
import { LOCAL_PERMIT_RULES } from '@packs/nh/rules/localPermits'
import { NOTICE_REQUIREMENT_RULES } from '@packs/nh/rules/noticeRequirements'
import { PLANNING_BOARD_RULES } from '@packs/nh/rules/planningBoard'
import { REGIONAL_IMPACT_BOARD_RULES } from '@packs/nh/rules/regionalImpact'
import { RTK_RULES } from '@packs/nh/rules/rightToKnow'
import { ZBA_RULES } from '@packs/nh/rules/zba'
import { NH_SWITCHES } from '@packs/nh/switches'
import type { PackManifest } from '@/features/packs/schema'

export const NH_PACK_MANIFEST: PackManifest = {
  id: 'nh',
  version: '0.18.0',
  rules: [
    ...BUILDING_RULES,
    ...APPEAL_RULES,
    ...CODE_RULES,
    ...PLANNING_BOARD_RULES,
    ...ZBA_RULES,
    ...REGIONAL_IMPACT_BOARD_RULES,
    ...DECISION_RULES,
    ...NOTICE_REQUIREMENT_RULES,
    ...LOCAL_PERMIT_RULES,
    ...ENFORCEMENT_RULES,
    ...RTK_RULES,
  ],
  classifications: NH_CLASSIFICATIONS,
  codeEditions: NH_CODE_EDITIONS,
  recordSeries: NH_RECORD_SERIES,
  recordSeriesDefaults: RECORD_SERIES_DEFAULTS,
  abutterParams: [NH_ABUTTER_PARAMS],
  roles: NH_ROLES,
  localOptions: NH_LOCAL_OPTIONS,
  determinations: NH_DETERMINATIONS,
  agencyRecipients: NH_AGENCY_RECIPIENTS,
  boardTypes: NH_BOARD_TYPES,
  lifecycles: [
    NH_BUILDING_PERMIT_LIFECYCLE,
    NH_PERMIT_LIFECYCLE,
    NH_PLANNING_BOARD_LIFECYCLE,
    NH_DESIGN_REVIEW_LIFECYCLE,
    NH_ZBA_LIFECYCLE,
    ...NH_APPEAL_LIFECYCLES,
    ...NH_ENFORCEMENT_LIFECYCLES,
    ...NH_ORDER_LIFECYCLES,
    ...NH_ENFORCEMENT_APPEAL_LIFECYCLES,
    ...NH_INSPECTION_LIFECYCLES,
    ...NH_RECORDS_LIFECYCLES,
  ],
  switches: NH_SWITCHES,
  clockGroups: NH_CLOCK_GROUPS,
  holdKinds: NH_HOLD_KINDS,
  linkKinds: [...NH_LINK_KINDS, ...NH_CASE_LINK_KINDS],
}
