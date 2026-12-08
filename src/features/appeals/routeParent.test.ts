import { describe, expect, it } from 'vitest'
import { routesForParent } from '@/features/appeals/routeClassification'
import type { AppealRoute } from '@/features/packs/schema'
import { XX_ROUTE } from '@/test/packs/xx/phaseFourFields'

const MOVE: AppealRoute = {
  ...XX_ROUTE,
  key: 'xx.any',
  from: { transitions: ['issue'] },
  node: null,
}
const ZONING_ORDER: AppealRoute = {
  ...MOVE,
  key: 'xx.zoning',
  parentLifecycles: ['xx.zoning_order'],
}
const BUILDING_ORDER: AppealRoute = {
  ...MOVE,
  key: 'xx.building',
  parentLifecycles: ['xx.building_order'],
}
const BUILDING_NOTICE: AppealRoute = {
  ...MOVE,
  key: 'xx.building_notice',
  findingKinds: ['building_code'],
}
const NARROWED: AppealRoute = { ...MOVE, key: 'xx.narrowed', excludedClassifications: ['xx.plat'] }

const parent = (over: Partial<Parameters<typeof routesForParent>[1]>) => ({
  classification: null,
  lifecycleKey: null,
  findingKinds: null,
  ...over,
})

const keys = (routes: readonly AppealRoute[], p: Parameters<typeof routesForParent>[1]) =>
  routesForParent(routes, p).map((r) => r.key)

describe('the routes that serve a parent', () => {
  it('picks the route whose parent lifecycles name the parent case', () => {
    const routes = [ZONING_ORDER, BUILDING_ORDER]
    expect(keys(routes, parent({ lifecycleKey: 'xx.building_order' }))).toEqual(['xx.building'])
    expect(keys(routes, parent({ lifecycleKey: 'xx.zoning_order' }))).toEqual(['xx.zoning'])
  })

  it('serves no parent without a lifecycle when the route names lifecycles', () =>
    expect(keys([ZONING_ORDER], parent({}))).toEqual([]))

  it('prefers the route whose finding kinds cover every finding', () =>
    expect(
      keys([MOVE, BUILDING_NOTICE], parent({ findingKinds: ['building_code', 'building_code'] })),
    ).toEqual(['xx.building_notice']))

  it('sends a notice with mixed findings to the route without finding kinds', () =>
    expect(
      keys(
        [MOVE, BUILDING_NOTICE],
        parent({ findingKinds: ['building_code', 'zoning_ordinance'] }),
      ),
    ).toEqual(['xx.any']))

  it('reads the classification even when no other route excludes one', () =>
    expect(keys([NARROWED, MOVE], parent({ classification: 'xx.plat' }))).toEqual(['xx.any']))

  it('offers every route that serves when none is narrower', () =>
    expect(keys([NARROWED, MOVE], parent({ classification: 'xx.permit' }))).toEqual([
      'xx.narrowed',
      'xx.any',
    ]))
})
