import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NH_CASE_LINK_KINDS } from '@packs/nh/caseLinkKinds'
import { NH_LINK_KINDS } from '@packs/nh/holdKinds'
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
import { NH_SOURCE } from '@packs/nh/source'
import { ALARM_REGISTRATION_STARTER } from '@packs/nh/starters/alarmRegistration'
import { PLANNING_BOARD_STARTERS } from '@packs/nh/starters/boards/planningBoard'
import { ZBA_STARTERS } from '@packs/nh/starters/boards/zba'
import { BUILDING_DEMOLITION_STARTER } from '@packs/nh/starters/buildingDemolition'
import { DRIVEWAY_STARTER } from '@packs/nh/starters/driveway'
import { ELECTRICAL_STARTER } from '@packs/nh/starters/electrical'
import { ENERGY_CODE_STARTER } from '@packs/nh/starters/energyCode'
import { HOME_OCCUPATION_STARTER } from '@packs/nh/starters/homeOccupation'
import { INVOLUNTARY_MERGER_STARTER } from '@packs/nh/starters/involuntaryMerger'
import { MECHANICAL_GAS_STARTER } from '@packs/nh/starters/mechanicalGas'
import { OCCUPANCY_REQUEST_STARTER } from '@packs/nh/starters/occupancyRequest'
import { PLUMBING_STARTER } from '@packs/nh/starters/plumbing'
import { SEPTIC_CAP_OFF_STARTER } from '@packs/nh/starters/septicCapOff'
import { SHORT_TERM_RENTAL_STARTER } from '@packs/nh/starters/shortTermRental'
import { SIGN_STARTER } from '@packs/nh/starters/sign'
import { STREET_ADDRESS_STARTER } from '@packs/nh/starters/streetAddress'
import { TEMPORARY_STRUCTURE_STARTER } from '@packs/nh/starters/temporaryStructure'
import { TEMPORARY_USE_STARTER } from '@packs/nh/starters/temporaryUse'
import { VOLUNTARY_MERGER_STARTER } from '@packs/nh/starters/voluntaryMerger'
import { emitPackFiles, type PackLayout } from '../../scripts/packs/yaml/emitPack'

const RULES = [
  ['building', BUILDING_RULES],
  ['appeals', APPEAL_RULES],
  ['code', CODE_RULES],
  ['planningBoard', PLANNING_BOARD_RULES],
  ['zba', ZBA_RULES],
  ['regionalImpact', REGIONAL_IMPACT_BOARD_RULES],
  ['decisions', DECISION_RULES],
  ['noticeRequirements', NOTICE_REQUIREMENT_RULES],
  ['localPermits', LOCAL_PERMIT_RULES],
  ['enforcement', ENFORCEMENT_RULES],
  ['rightToKnow', RTK_RULES],
] as const

const LIFECYCLES = [
  ['permit', [NH_BUILDING_PERMIT_LIFECYCLE, NH_PERMIT_LIFECYCLE]],
  ['boards', [NH_PLANNING_BOARD_LIFECYCLE, NH_DESIGN_REVIEW_LIFECYCLE, NH_ZBA_LIFECYCLE]],
  ['appeals', NH_APPEAL_LIFECYCLES],
  ['enforcement', NH_ENFORCEMENT_LIFECYCLES],
  ['orders', NH_ORDER_LIFECYCLES],
  ['enforcementAppeals', NH_ENFORCEMENT_APPEAL_LIFECYCLES],
  ['inspections', NH_INSPECTION_LIFECYCLES],
  ['records', NH_RECORDS_LIFECYCLES],
] as const

const STARTERS = [
  ['buildingDemolition', [BUILDING_DEMOLITION_STARTER]],
  ['electrical', [ELECTRICAL_STARTER]],
  ['plumbing', [PLUMBING_STARTER]],
  ['mechanicalGas', [MECHANICAL_GAS_STARTER]],
  ['boards/planningBoard', PLANNING_BOARD_STARTERS],
  ['boards/zba', ZBA_STARTERS],
  ['driveway', [DRIVEWAY_STARTER]],
  ['sign', [SIGN_STARTER]],
  ['homeOccupation', [HOME_OCCUPATION_STARTER]],
  ['alarmRegistration', [ALARM_REGISTRATION_STARTER]],
  ['streetAddress', [STREET_ADDRESS_STARTER]],
  ['occupancyRequest', [OCCUPANCY_REQUEST_STARTER]],
  ['septicCapOff', [SEPTIC_CAP_OFF_STARTER]],
  ['temporaryStructure', [TEMPORARY_STRUCTURE_STARTER]],
  ['shortTermRental', [SHORT_TERM_RENTAL_STARTER]],
  ['voluntaryMerger', [VOLUNTARY_MERGER_STARTER]],
  ['involuntaryMerger', [INVOLUNTARY_MERGER_STARTER]],
  ['energyCode', [ENERGY_CODE_STARTER]],
  ['temporaryUse', [TEMPORARY_USE_STARTER]],
] as const

const runs = (folder: string, entries: readonly (readonly [string, readonly unknown[]])[]) =>
  entries.map(([module, items]) => ({ file: `${folder}/${module}.yaml`, items }))

const LAYOUT: PackLayout = {
  'manifest.rules': runs('rules', RULES),
  'manifest.classifications': 'classifications.yaml',
  'manifest.codeEditions': 'codeEditions.yaml',
  'manifest.recordSeries': 'recordSeries.yaml',
  'manifest.recordSeriesDefaults': 'recordSeriesDefaults.yaml',
  'manifest.abutterParams': 'abutters/params.yaml',
  'manifest.roles': 'roles.yaml',
  'manifest.localOptions': 'localOptions.yaml',
  'manifest.determinations': 'determinations.yaml',
  'manifest.agencyRecipients': 'agencyRecipients.yaml',
  'manifest.boardTypes': 'boardTypes.yaml',
  'manifest.lifecycles': runs('lifecycles', LIFECYCLES),
  'manifest.switches': 'switches.yaml',
  'manifest.clockGroups': 'clockGroups.yaml',
  'manifest.holdKinds': 'holdKinds.yaml',
  'manifest.linkKinds': [
    { file: 'linkKinds/holdKinds.yaml', items: NH_LINK_KINDS },
    { file: 'linkKinds/caseLinkKinds.yaml', items: NH_CASE_LINK_KINDS },
  ],
  starters: runs('starters', STARTERS),
  inspectionSettingsDefault: 'starters/inspectionSettings.yaml',
  counting: 'counting.yaml',
  licenseTypes: 'licenseTypes.yaml',
  defaultLicenseTypes: 'defaultLicenseTypes.yaml',
  rtkExemptions: 'rtkExemptions.yaml',
  appealRoutes: 'appealRoutes.yaml',
  parcelIdFormats: 'parcelIdFormats.yaml',
  stateCodeSections: 'stateCodeSections.yaml',
  ruleAreas: 'ruleAreas.yaml',
  orderTexts: 'starters/orderTexts.yaml',
}

const ROOT = path.dirname(new URL(import.meta.url).pathname)

for (const [file, text] of emitPackFiles(NH_SOURCE, LAYOUT)) {
  const target = path.join(ROOT, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, text)
}
