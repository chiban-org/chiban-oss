import { afterEach, describe, expect, it } from 'vitest'
import { isApplicationClassification } from '@/features/applications/applicationTypeSchema'
import { gateAnchor } from '@/features/applications/gateAnchor'
import { regionalGateDefinitions } from '@/features/boards/regionalGate'
import { codeEditionApplies } from '@/features/building/codeEditionApplies'
import { buildingGateDefinitions } from '@/features/building/gates'
import { censusBuildingClassifications } from '@/features/census/classify'
import { ruleChoicesFor } from '@/features/config/ruleChoices'
import { decisionDeadlineKeys } from '@/features/decisions/decisionClocks'
import { varianceGateDefinitions } from '@/features/decisions/recordingGate'
import { defaultParcelFileVisibility } from '@/features/documents/parcelVisibility'
import { suspensionLabel } from '@/features/lifecycle/suspensionLabel'
import { loadPack } from '@/features/packs/loadPack'
import { packInfo } from '@/features/packs/packInfo'
import { setActivePackForTest, withPackForTest } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { groupPortalTypes } from '@/features/portal/typeGroups'
import { XX_PACK } from '@/test/packs/xx'
import { XX_FOLLOW_UPS } from '@/test/packs/xx/followUps'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import {
  XX_PROJECT_FINALITY_BY_BOARD,
  XX_PROJECT_FINALITY_BY_OUTCOME,
} from '@/test/packs/xx/projectFinality'
import { XX_SCOPED_APPEAL_WINDOW } from '@/test/packs/xx/scopedAppealWindow'
import { XX_TOWN_SET_APPEAL_WINDOW } from '@/test/packs/xx/settingVariants'
import { XX_SIGNIFICANT_ROUTES } from '@/test/packs/xx/significance'
import { XX_VARIANCE_GATE, XX_VARIANCE_GATE_KEY } from '@/test/packs/xx/varianceGate'
import { XX_NO_BUILDING } from '@/test/packs/xx/variants'

afterEach(() => setActivePackForTest(null))

describe('a fictional pack with every optional role absent', () => {
  it('loads, validates and reports itself through the registry', () => {
    withPackForTest(XX_PACK, () => {
      expect(loadPack().id).toBe('xx')
      expect(packInfo()).toMatchObject({ id: 'xx', version: '0.16.0' })
      expect(packRoles().rules.regionalImpactGate).toBeNull()
    })
  })

  it('registers no regional impact or code edition gate', () => {
    withPackForTest(XX_PACK, () => {
      expect(buildingGateDefinitions()).toEqual([])
      expect(regionalGateDefinitions()).toEqual([])
    })
    const nhKeys = buildingGateDefinitions().map((g) => g.key)
    expect(nhKeys).toEqual(['nh.bp.code_edition_recorded', 'nh.bp.regional_impact'])
    expect(regionalGateDefinitions().map((g) => g.key)).toEqual(['nh.ri.determination'])
  })

  it('registers the variance gate only when a pack names it', () => {
    expect(varianceGateDefinitions()).toEqual([])
    withPackForTest(XX_PACK, () => expect(varianceGateDefinitions()).toEqual([]))
    withPackForTest(XX_VARIANCE_GATE, () =>
      expect(varianceGateDefinitions().map((g) => [g.key, g.appliesTo, g.boundBy])).toEqual([
        [XX_VARIANCE_GATE_KEY, ['active', 'decided'], null],
      ]),
    )
  })

  it('offers no code edition record for its building permits', () => {
    withPackForTest(XX_PACK, () =>
      expect(codeEditionApplies('xx.building_permit', { 'xx.code': 'xx.code.a' })).toBe(false),
    )
    expect(codeEditionApplies('nh.building_permit', { building_code_choice: 'state_code' })).toBe(
      true,
    )
    expect(codeEditionApplies('nh.building_permit', { building_code_choice: null })).toBe(false)
  })

  it('sends no gate to the regional impact panel', () => {
    withPackForTest(XX_PACK, () => {
      expect(gateAnchor('nh.bp.regional_impact')).toBe('requirements')
    })
    expect(gateAnchor('nh.bp.regional_impact')).toBe('regional-impact')
  })

  it('labels a suspended application without an appeal suspension rule', () => {
    withPackForTest(XX_PACK, () => expect(suspensionLabel()).toBe('Suspended'))
    expect(suspensionLabel()).toBe('Suspended by appeal (RSA 676:6)')
  })

  it('reads its own classifications, record series and rule groups', () => {
    withPackForTest(XX_PACK, () => {
      expect(isApplicationClassification('xx.building_permit')).toBe(true)
      expect(isApplicationClassification('nh.building_permit')).toBe(false)
      expect(defaultParcelFileVisibility('xx.rs.permits')).toBe('public')
      const rules = [
        { key: 'xx.bp.decision', label: 'Decision' },
        { key: 'xx.rtk.response', label: 'Response' },
      ]
      expect(
        ruleChoicesFor(rules, { boardKind: 'planning_board' }, packRoles().ruleGroups).map(
          (r) => r.key,
        ),
      ).toEqual(['xx.rtk.response'])
    })
  })
})

describe('a fictional pack with no building permit', () => {
  it('skips a null building permit decision in the decision clock keys', () => {
    withPackForTest(XX_NO_BUILDING, () => expect(decisionDeadlineKeys()).not.toContain(null))
    expect(decisionDeadlineKeys()).toContain('nh.bp.decision')
  })

  it('groups no type as building office when the pack has no building permit', () => {
    withPackForTest(XX_NO_BUILDING, () =>
      expect(
        groupPortalTypes([{ key: 'X', label: 'X', classification: 'xx.trade_permit' }]).groups.map(
          (g) => g.title,
        ),
      ).toEqual(['Registrations and other']),
    )
  })

  it('has no census classification', () => {
    withPackForTest(XX_NO_BUILDING, () => expect(censusBuildingClassifications()).toEqual([]))
    expect(censusBuildingClassifications()).toEqual(['nh.building_permit'])
  })

  it('offers no code edition record', () => {
    withPackForTest(XX_NO_BUILDING, () =>
      expect(codeEditionApplies(undefined, { building_code_choice: 'state_code' })).toBe(false),
    )
  })

  it('keeps every fictional appeal route valid against its manifest', () => {
    const packs = [
      XX_PACK,
      XX_FOLLOW_UPS,
      XX_HOOK_PACK,
      XX_MAP_AMENDMENT,
      XX_PROJECT_FINALITY_BY_BOARD,
      XX_PROJECT_FINALITY_BY_OUTCOME,
      XX_SCOPED_APPEAL_WINDOW,
      XX_TOWN_SET_APPEAL_WINDOW,
      XX_SIGNIFICANT_ROUTES,
    ]
    for (const pack of packs)
      expect(appealRouteIssues(pack.appealRoutes, pack.manifest)).toEqual([])
  })
})
