import { KY_ABUTTER_PARAMS } from '@packs/ky/abutters/params'
import { KY_AGENCY_RECIPIENTS } from '@packs/ky/agencyRecipients'
import { KY_BOARD_TYPES } from '@packs/ky/boardSchema'
import { KY_CASE_LINK_KINDS } from '@packs/ky/caseLinkKinds'
import { KY_CLASSIFICATIONS } from '@packs/ky/classifications'
import { KY_CODE_EDITIONS } from '@packs/ky/codeEditions'
import { KY_DETERMINATIONS } from '@packs/ky/determinations'
import { KY_PACK_EVENTS } from '@packs/ky/events'
import { KY_LIFECYCLE_ROLES, KY_LINK_KINDS } from '@packs/ky/lifecycleRoles'
import {
  KY_BOARD_APPEAL_LIFECYCLE,
  KY_COURT_PETITION_LIFECYCLE,
} from '@packs/ky/lifecycles/appeals'
import { KY_BOARD_OF_ADJUSTMENT_LIFECYCLE } from '@packs/ky/lifecycles/boards'
import { KY_BUILDING_APPEAL_LIFECYCLE } from '@packs/ky/lifecycles/buildingAppeals'
import { KY_CITATION_LIFECYCLES } from '@packs/ky/lifecycles/citations'
import { KY_ENFORCEMENT_LIFECYCLES } from '@packs/ky/lifecycles/enforcement'
import { KY_INSPECTION_LIFECYCLES } from '@packs/ky/lifecycles/inspections'
import { KY_MAP_AMENDMENT_LIFECYCLE } from '@packs/ky/lifecycles/mapAmendment'
import { KY_ELECTRICAL_PERMIT_LIFECYCLE, KY_PERMIT_LIFECYCLE } from '@packs/ky/lifecycles/permit'
import { KY_PLAT_LIFECYCLE } from '@packs/ky/lifecycles/plat'
import { KY_RECORDS_LIFECYCLES } from '@packs/ky/lifecycles/records'
import { KY_LOCAL_OPTIONS } from '@packs/ky/localOptions'
import { KY_RECORD_SERIES, KY_RECORD_SERIES_DEFAULTS } from '@packs/ky/recordSeries'
import { KY_ROLES } from '@packs/ky/roles'
import { KY_BOA_APPEAL_RULES } from '@packs/ky/rules/appeals'
import { BOARD_OF_ADJUSTMENT_RULES } from '@packs/ky/rules/boardOfAdjustment'
import { KY_BOA_NOTICE_RULES } from '@packs/ky/rules/boardOfAdjustmentNotices'
import { KY_CITATION_RULES } from '@packs/ky/rules/citations'
import { KY_ENFORCEMENT_RULES } from '@packs/ky/rules/enforcement'
import { KY_FOLLOW_UP_RULES } from '@packs/ky/rules/followUps'
import { KY_MA_CLOCKS } from '@packs/ky/rules/mapAmendment'
import { KY_MA_NOTICE_LEADS, KY_MA_NOTICES } from '@packs/ky/rules/mapAmendmentNotices'
import { KY_PERMIT_REVIEW_RULES } from '@packs/ky/rules/permitReview'
import { KY_PLAT_RULES } from '@packs/ky/rules/plats'
import { RECORDS_RULES } from '@packs/ky/rules/records'
import { KY_SWITCHES } from '@packs/ky/switches'
import type { PackManifest } from '@/features/packs/schema'

export const KY_PACK_MANIFEST: PackManifest = {
  id: 'ky',
  version: '0.18.0',
  rules: [
    ...BOARD_OF_ADJUSTMENT_RULES,
    ...KY_BOA_NOTICE_RULES,
    ...KY_BOA_APPEAL_RULES,
    ...KY_PLAT_RULES,
    ...RECORDS_RULES,
    ...KY_MA_CLOCKS,
    ...KY_MA_NOTICE_LEADS,
    ...KY_MA_NOTICES,
    ...KY_FOLLOW_UP_RULES,
    ...KY_PERMIT_REVIEW_RULES,
    ...KY_CITATION_RULES,
    ...KY_ENFORCEMENT_RULES,
  ],
  classifications: KY_CLASSIFICATIONS,
  codeEditions: KY_CODE_EDITIONS,
  recordSeries: KY_RECORD_SERIES,
  recordSeriesDefaults: KY_RECORD_SERIES_DEFAULTS,
  abutterParams: [KY_ABUTTER_PARAMS],
  roles: KY_ROLES,
  localOptions: KY_LOCAL_OPTIONS,
  determinations: KY_DETERMINATIONS,
  agencyRecipients: KY_AGENCY_RECIPIENTS,
  boardTypes: KY_BOARD_TYPES,
  lifecycles: [
    KY_PERMIT_LIFECYCLE,
    KY_ELECTRICAL_PERMIT_LIFECYCLE,
    KY_BOARD_OF_ADJUSTMENT_LIFECYCLE,
    KY_PLAT_LIFECYCLE,
    KY_MAP_AMENDMENT_LIFECYCLE,
    KY_BOARD_APPEAL_LIFECYCLE,
    KY_BUILDING_APPEAL_LIFECYCLE,
    KY_COURT_PETITION_LIFECYCLE,
    ...KY_ENFORCEMENT_LIFECYCLES,
    ...KY_CITATION_LIFECYCLES,
    ...KY_INSPECTION_LIFECYCLES,
    ...KY_RECORDS_LIFECYCLES,
  ],
  switches: KY_SWITCHES,
  lifecycleRoles: KY_LIFECYCLE_ROLES,
  events: KY_PACK_EVENTS,
  linkKinds: [...KY_LINK_KINDS, ...KY_CASE_LINK_KINDS],
}
