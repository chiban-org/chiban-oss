import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { sourceOf } from '@/features/packs/source/sourceOf'
import { emitPackFiles, type PackLayout } from '../../scripts/packs/yaml/emitPack'
import { KY_CASE_LINK_KINDS } from './caseLinkKinds'
import { PACK_CODE } from './code'
import { KY_PACK } from './index'
import { KY_DEFAULT_LICENSE_TYPES } from './licenseTypes'
import { KY_LINK_KINDS } from './lifecycleRoles'
import { KY_BOARD_APPEAL_LIFECYCLE, KY_COURT_PETITION_LIFECYCLE } from './lifecycles/appeals'
import { KY_BOARD_OF_ADJUSTMENT_LIFECYCLE } from './lifecycles/boards'
import { KY_BUILDING_APPEAL_LIFECYCLE } from './lifecycles/buildingAppeals'
import { KY_CITATION_LIFECYCLES } from './lifecycles/citations'
import { KY_ENFORCEMENT_LIFECYCLES } from './lifecycles/enforcement'
import { KY_INSPECTION_LIFECYCLES } from './lifecycles/inspections'
import { KY_MAP_AMENDMENT_LIFECYCLE } from './lifecycles/mapAmendment'
import { KY_ELECTRICAL_PERMIT_LIFECYCLE, KY_PERMIT_LIFECYCLE } from './lifecycles/permit'
import { KY_PLAT_LIFECYCLE } from './lifecycles/plat'
import { KY_RECORDS_LIFECYCLES } from './lifecycles/records'
import { KY_BOA_APPEAL_RULES } from './rules/appeals'
import { BOARD_OF_ADJUSTMENT_RULES } from './rules/boardOfAdjustment'
import { KY_BOA_NOTICE_RULES } from './rules/boardOfAdjustmentNotices'
import { KY_CITATION_RULES } from './rules/citations'
import { KY_ENFORCEMENT_RULES } from './rules/enforcement'
import { KY_FOLLOW_UP_RULES } from './rules/followUps'
import { KY_MA_CLOCKS } from './rules/mapAmendment'
import { KY_MA_NOTICE_LEADS, KY_MA_NOTICES } from './rules/mapAmendmentNotices'
import { KY_PERMIT_REVIEW_RULES } from './rules/permitReview'
import { KY_PLAT_RULES } from './rules/plats'
import { RECORDS_RULES } from './rules/records'
import { KY_ADMIN_APPEAL_STARTER } from './starters/boards/adminAppeal'
import { KY_CONDITIONAL_USE_STARTER } from './starters/boards/conditionalUse'
import { KY_FINAL_PLAT_STARTER, KY_PRELIMINARY_PLAT_STARTER } from './starters/boards/plats'
import { KY_VARIANCE_STARTER } from './starters/boards/variance'
import { KY_BUILDING_STARTER } from './starters/building'
import { KY_ELECTRICAL_STARTER } from './starters/electrical'
import { KY_MAP_AMENDMENT_STARTER } from './starters/mapAmendment'
import { KY_SINGLE_FAMILY_STARTER } from './starters/singleFamily'

const KY_ROOT = 'packs/ky'

const KY_LAYOUT: PackLayout = {
  'manifest.rules': [
    { file: 'rules/boardOfAdjustment.yaml', items: BOARD_OF_ADJUSTMENT_RULES },
    { file: 'rules/boardOfAdjustmentNotices.yaml', items: KY_BOA_NOTICE_RULES },
    { file: 'rules/appeals.yaml', items: KY_BOA_APPEAL_RULES },
    { file: 'rules/plats.yaml', items: KY_PLAT_RULES },
    { file: 'rules/records.yaml', items: RECORDS_RULES },
    { file: 'rules/mapAmendment.yaml', items: KY_MA_CLOCKS },
    { file: 'rules/mapAmendmentNotices.yaml', items: [...KY_MA_NOTICE_LEADS, ...KY_MA_NOTICES] },
    { file: 'rules/followUps.yaml', items: KY_FOLLOW_UP_RULES },
    { file: 'rules/permitReview.yaml', items: KY_PERMIT_REVIEW_RULES },
    { file: 'rules/citations.yaml', items: KY_CITATION_RULES },
    { file: 'rules/enforcement.yaml', items: KY_ENFORCEMENT_RULES },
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
    {
      file: 'lifecycles/permit.yaml',
      items: [KY_PERMIT_LIFECYCLE, KY_ELECTRICAL_PERMIT_LIFECYCLE],
    },
    { file: 'lifecycles/boards.yaml', items: [KY_BOARD_OF_ADJUSTMENT_LIFECYCLE] },
    { file: 'lifecycles/plat.yaml', items: [KY_PLAT_LIFECYCLE] },
    { file: 'lifecycles/mapAmendment.yaml', items: [KY_MAP_AMENDMENT_LIFECYCLE] },
    { file: 'lifecycles/appeals.yaml', items: [KY_BOARD_APPEAL_LIFECYCLE] },
    { file: 'lifecycles/buildingAppeals.yaml', items: [KY_BUILDING_APPEAL_LIFECYCLE] },
    { file: 'lifecycles/courtPetition.yaml', items: [KY_COURT_PETITION_LIFECYCLE] },
    { file: 'lifecycles/enforcement.yaml', items: KY_ENFORCEMENT_LIFECYCLES },
    { file: 'lifecycles/citations.yaml', items: KY_CITATION_LIFECYCLES },
    { file: 'lifecycles/inspections.yaml', items: KY_INSPECTION_LIFECYCLES },
    { file: 'lifecycles/records.yaml', items: KY_RECORDS_LIFECYCLES },
  ],
  'manifest.switches': 'switches.yaml',
  'manifest.lifecycleRoles': 'lifecycleRoles.yaml',
  'manifest.events': 'events.yaml',
  'manifest.linkKinds': [
    { file: 'linkKinds/lifecycleRoles.yaml', items: KY_LINK_KINDS },
    { file: 'linkKinds/caseLinkKinds.yaml', items: KY_CASE_LINK_KINDS },
  ],
  starters: [
    { file: 'starters/building.yaml', items: [KY_BUILDING_STARTER] },
    { file: 'starters/singleFamily.yaml', items: [KY_SINGLE_FAMILY_STARTER] },
    { file: 'starters/electrical.yaml', items: [KY_ELECTRICAL_STARTER] },
    { file: 'starters/mapAmendment.yaml', items: [KY_MAP_AMENDMENT_STARTER] },
    { file: 'starters/boards/variance.yaml', items: [KY_VARIANCE_STARTER] },
    { file: 'starters/boards/conditionalUse.yaml', items: [KY_CONDITIONAL_USE_STARTER] },
    { file: 'starters/boards/adminAppeal.yaml', items: [KY_ADMIN_APPEAL_STARTER] },
    {
      file: 'starters/boards/plats.yaml',
      items: [KY_PRELIMINARY_PLAT_STARTER, KY_FINAL_PLAT_STARTER],
    },
  ],
  inspectionSettingsDefault: 'starters/inspectionSettings.yaml',
  counting: 'counting.yaml',
  licenseTypes: 'licenseTypes.yaml',
  defaultLicenseTypes: 'defaultLicenseTypes.yaml',
  rtkExemptions: 'rtkExemptions.yaml',
  appealRoutes: 'appealRoutes.yaml',
  parcelIdFormats: 'parcelIdFormats.yaml',
  ruleAreas: 'ruleAreas.yaml',
  orderTexts: 'orderTexts.yaml',
  restrictionFee: 'restrictionFee.yaml',
}

const files = emitPackFiles(sourceOf(KY_PACK, PACK_CODE, KY_DEFAULT_LICENSE_TYPES), KY_LAYOUT)
for (const [file, text] of files) {
  const target = path.join(KY_ROOT, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, text)
}
