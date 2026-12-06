import { describe, expect, it } from 'vitest'
import { XX_TOWN_FACT_LIFECYCLES } from '@/test/packs/xx/townFactLifecycle'
import { lifecycleFor } from './lifecycleFor'

const PACK = XX_TOWN_FACT_LIFECYCLES.manifest
const VARIANCE = PACK.classifications.find((c) => c.key === 'xx.board_variance')
const PERMIT = PACK.classifications.find((c) => c.key === 'xx.building_permit')

describe('lifecycleFor', () => {
  it('uses the lifecycle the classification names', () =>
    expect(lifecycleFor(PERMIT as never, {}, PACK)).toEqual({ key: 'xx.permit', version: 1 }))
  it('uses the lifecycle for the fact value', () =>
    expect(lifecycleFor(VARIANCE as never, { 'xx.procedure': 'city' }, PACK)).toEqual({
      key: 'xx.board_city',
      version: 1,
    }))
  it('falls back to the default for an unset or unknown value', () => {
    expect(lifecycleFor(VARIANCE as never, {}, PACK)?.key).toBe('xx.board')
    expect(lifecycleFor(VARIANCE as never, { 'xx.procedure': 'village' }, PACK)?.key).toBe(
      'xx.board',
    )
  })
})
