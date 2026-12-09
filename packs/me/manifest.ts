import { ME_ABUTTER_PARAMS } from '@packs/me/abutters/params'
import { ME_BOARD_TYPES } from '@packs/me/boardSchema'
import { ME_CASE_LINK_KINDS } from '@packs/me/caseLinkKinds'
import { ME_CLASSIFICATIONS } from '@packs/me/classifications'
import { ME_CODE_EDITIONS } from '@packs/me/codeEditions'
import { ME_AGENCY_RECIPIENTS, ME_DETERMINATIONS } from '@packs/me/determinations'
import { ME_PACK_EVENTS } from '@packs/me/events'
import { ME_CLOCK_GROUPS, ME_HOLD_KINDS } from '@packs/me/holdKinds'
import { ME_APPEAL_LIFECYCLES } from '@packs/me/lifecycles/appeals'
import {
  ME_BOARD_OF_APPEALS_LIFECYCLE,
  ME_PLANNING_BOARD_LIFECYCLE,
  ME_SUBDIVISION_LIFECYCLE,
} from '@packs/me/lifecycles/boards'
import { ME_BUILDING_PERMIT_LIFECYCLE } from '@packs/me/lifecycles/buildingPermit'
import { ME_ENFORCEMENT_LIFECYCLES } from '@packs/me/lifecycles/enforcement'
import { ME_INSPECTION_LIFECYCLES } from '@packs/me/lifecycles/inspections'
import { ME_PERMIT_LIFECYCLE, ME_PLUMBING_PERMIT_LIFECYCLE } from '@packs/me/lifecycles/permit'
import { ME_PROJECT_LIFECYCLE } from '@packs/me/lifecycles/project'
import { ME_RECORDS_LIFECYCLES } from '@packs/me/lifecycles/records'
import { ME_LINK_KINDS } from '@packs/me/linkKinds'
import { ME_LOCAL_OPTIONS } from '@packs/me/localOptions'
import { ME_RECORD_SERIES, ME_RECORD_SERIES_DEFAULTS } from '@packs/me/recordSeries'
import { ME_ROLES } from '@packs/me/roles'
import { APPEAL_RULES } from '@packs/me/rules/appeals'
import { BOARD_OF_APPEALS_RULES } from '@packs/me/rules/boardOfAppeals'
import { BUILDING_RULES } from '@packs/me/rules/building'
import { ENFORCEMENT_RULES } from '@packs/me/rules/enforcement'
import { LOCAL_PERMIT_RULES } from '@packs/me/rules/localPermits'
import { PLANNING_BOARD_RULES } from '@packs/me/rules/planningBoard'
import { PLUMBING_RULES } from '@packs/me/rules/plumbing'
import { FOAA_RULES } from '@packs/me/rules/rightToKnow'
import { ME_SWITCHES } from '@packs/me/switches'
import type { PackManifest } from '@/features/packs/schema'

export const ME_PACK_MANIFEST: PackManifest = {
  id: 'me',
  version: '0.19.0',
  rules: [
    ...BUILDING_RULES,
    ...LOCAL_PERMIT_RULES,
    ...PLUMBING_RULES,
    ...PLANNING_BOARD_RULES,
    ...BOARD_OF_APPEALS_RULES,
    ...APPEAL_RULES,
    ...ENFORCEMENT_RULES,
    ...FOAA_RULES,
  ],
  classifications: ME_CLASSIFICATIONS,
  codeEditions: ME_CODE_EDITIONS,
  recordSeries: ME_RECORD_SERIES,
  recordSeriesDefaults: ME_RECORD_SERIES_DEFAULTS,
  abutterParams: [ME_ABUTTER_PARAMS],
  roles: ME_ROLES,
  localOptions: ME_LOCAL_OPTIONS,
  determinations: ME_DETERMINATIONS,
  agencyRecipients: ME_AGENCY_RECIPIENTS,
  boardTypes: ME_BOARD_TYPES,
  lifecycles: [
    ME_PERMIT_LIFECYCLE,
    ME_PLUMBING_PERMIT_LIFECYCLE,
    ME_BUILDING_PERMIT_LIFECYCLE,
    ME_PLANNING_BOARD_LIFECYCLE,
    ME_SUBDIVISION_LIFECYCLE,
    ME_BOARD_OF_APPEALS_LIFECYCLE,
    ME_PROJECT_LIFECYCLE,
    ...ME_APPEAL_LIFECYCLES,
    ...ME_ENFORCEMENT_LIFECYCLES,
    ...ME_INSPECTION_LIFECYCLES,
    ...ME_RECORDS_LIFECYCLES,
  ],
  switches: ME_SWITCHES,
  clockGroups: ME_CLOCK_GROUPS,
  holdKinds: ME_HOLD_KINDS,
  linkKinds: [...ME_LINK_KINDS, ...ME_CASE_LINK_KINDS],
  events: ME_PACK_EVENTS,
}
