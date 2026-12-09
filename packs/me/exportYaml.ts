import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { sourceOf } from '@/features/packs/source/sourceOf'
import type { PackLayout } from '../../scripts/packs/yaml/emitPack'
import { emitPackFiles } from '../../scripts/packs/yaml/emitPack'
import { ME_CASE_LINK_KINDS } from './caseLinkKinds'
import { PACK_CODE } from './code'
import { ME_PACK } from './index'
import { ME_DEFAULT_LICENSE_TYPES } from './licenseTypes'
import { ME_APPEAL_LIFECYCLES } from './lifecycles/appeals'
import {
  ME_BOARD_OF_APPEALS_LIFECYCLE,
  ME_PLANNING_BOARD_LIFECYCLE,
  ME_SUBDIVISION_LIFECYCLE,
} from './lifecycles/boards'
import { ME_BUILDING_PERMIT_LIFECYCLE } from './lifecycles/buildingPermit'
import { ME_ENFORCEMENT_LIFECYCLES } from './lifecycles/enforcement'
import { ME_INSPECTION_LIFECYCLES } from './lifecycles/inspections'
import { ME_PERMIT_LIFECYCLE, ME_PLUMBING_PERMIT_LIFECYCLE } from './lifecycles/permit'
import { ME_PROJECT_LIFECYCLE } from './lifecycles/project'
import { ME_RECORDS_LIFECYCLES } from './lifecycles/records'
import { ME_LINK_KINDS } from './linkKinds'
import { APPEAL_RULES } from './rules/appeals'
import { BOARD_OF_APPEALS_RULES } from './rules/boardOfAppeals'
import { BUILDING_RULES } from './rules/building'
import { ENFORCEMENT_RULES } from './rules/enforcement'
import { LOCAL_PERMIT_RULES } from './rules/localPermits'
import { PLANNING_BOARD_RULES } from './rules/planningBoard'
import { PLUMBING_RULES } from './rules/plumbing'
import { FOAA_RULES } from './rules/rightToKnow'
import { ADMIN_APPEAL_STARTER } from './starters/boards/adminAppeal'
import { SITE_PLAN_STARTER } from './starters/boards/sitePlan'
import { SUBDIVISION_STARTER } from './starters/boards/subdivision'
import { VARIANCE_STARTER } from './starters/boards/variance'
import { BUILDING_STARTER } from './starters/building'
import { DEMOLITION_STARTER } from './starters/demolition'
import { INTERNAL_PLUMBING_STARTER } from './starters/internalPlumbing'
import { LAND_USE_STARTER } from './starters/landUse'
import { SEASONAL_CONVERSION_STARTER } from './starters/seasonalConversion'
import { SHORELAND_STARTER } from './starters/shoreland'
import { SIGN_STARTER } from './starters/sign'
import { SUBSURFACE_WASTEWATER_STARTER } from './starters/subsurfaceWastewater'

const LAYOUT: PackLayout = {
  'manifest.rules': [
    { file: 'rules/building.yaml', items: BUILDING_RULES },
    { file: 'rules/localPermits.yaml', items: LOCAL_PERMIT_RULES },
    { file: 'rules/plumbing.yaml', items: PLUMBING_RULES },
    { file: 'rules/planningBoard.yaml', items: PLANNING_BOARD_RULES },
    { file: 'rules/boardOfAppeals.yaml', items: BOARD_OF_APPEALS_RULES },
    { file: 'rules/appeals.yaml', items: APPEAL_RULES },
    { file: 'rules/enforcement.yaml', items: ENFORCEMENT_RULES },
    { file: 'rules/rightToKnow.yaml', items: FOAA_RULES },
  ],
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
  'manifest.lifecycles': [
    { file: 'lifecycles/permit.yaml', items: [ME_PERMIT_LIFECYCLE, ME_PLUMBING_PERMIT_LIFECYCLE] },
    { file: 'lifecycles/buildingPermit.yaml', items: [ME_BUILDING_PERMIT_LIFECYCLE] },
    {
      file: 'lifecycles/boards.yaml',
      items: [ME_PLANNING_BOARD_LIFECYCLE, ME_SUBDIVISION_LIFECYCLE, ME_BOARD_OF_APPEALS_LIFECYCLE],
    },
    { file: 'lifecycles/project.yaml', items: [ME_PROJECT_LIFECYCLE] },
    { file: 'lifecycles/appeals.yaml', items: ME_APPEAL_LIFECYCLES },
    { file: 'lifecycles/enforcement.yaml', items: ME_ENFORCEMENT_LIFECYCLES },
    { file: 'lifecycles/inspections.yaml', items: ME_INSPECTION_LIFECYCLES },
    { file: 'lifecycles/records.yaml', items: ME_RECORDS_LIFECYCLES },
  ],
  'manifest.switches': 'switches.yaml',
  'manifest.clockGroups': 'clockGroups.yaml',
  'manifest.holdKinds': 'holdKinds.yaml',
  'manifest.linkKinds': [
    { file: 'linkKinds/linkKinds.yaml', items: ME_LINK_KINDS },
    { file: 'linkKinds/caseLinkKinds.yaml', items: ME_CASE_LINK_KINDS },
  ],
  'manifest.events': 'events.yaml',
  starters: [
    { file: 'starters/building.yaml', items: [BUILDING_STARTER] },
    { file: 'starters/shoreland.yaml', items: [SHORELAND_STARTER] },
    { file: 'starters/landUse.yaml', items: [LAND_USE_STARTER] },
    { file: 'starters/internalPlumbing.yaml', items: [INTERNAL_PLUMBING_STARTER] },
    { file: 'starters/subsurfaceWastewater.yaml', items: [SUBSURFACE_WASTEWATER_STARTER] },
    { file: 'starters/seasonalConversion.yaml', items: [SEASONAL_CONVERSION_STARTER] },
    { file: 'starters/demolition.yaml', items: [DEMOLITION_STARTER] },
    { file: 'starters/sign.yaml', items: [SIGN_STARTER] },
    { file: 'starters/boards/variance.yaml', items: [VARIANCE_STARTER] },
    { file: 'starters/boards/adminAppeal.yaml', items: [ADMIN_APPEAL_STARTER] },
    { file: 'starters/boards/subdivision.yaml', items: [SUBDIVISION_STARTER] },
    { file: 'starters/boards/sitePlan.yaml', items: [SITE_PLAN_STARTER] },
  ],
  inspectionSettingsDefault: 'starters/inspectionSettings.yaml',
  counting: 'counting.yaml',
  licenseTypes: 'licenseTypes.yaml',
  defaultLicenseTypes: 'defaultLicenseTypes.yaml',
  rtkExemptions: 'rtkExemptions.yaml',
  appealRoutes: 'appealRoutes.yaml',
  parcelIdFormats: 'parcelIdFormats.yaml',
  ruleAreas: 'ruleAreas.yaml',
  orderTexts: 'starters/orderTexts.yaml',
}

const ROOT = 'packs/me'
const source = sourceOf(ME_PACK, PACK_CODE, ME_DEFAULT_LICENSE_TYPES)
for (const [file, text] of emitPackFiles(source, LAYOUT)) {
  const target = path.join(ROOT, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, text)
}
