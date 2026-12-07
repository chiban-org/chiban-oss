import { describe, expect, it } from 'vitest'
import { CONFIG_KINDS, CONFIG_SCHEMAS } from '@/features/config/kinds'
import { skeletonBody } from '@/features/config/skeletons'
import { loadPack } from '@/features/packs/loadPack'

describe('skeletonBody', () => {
  it.each(CONFIG_KINDS)('the new %s skeleton passes its schema', (kind) => {
    const key = kind === 'town_rule_setting' ? 'town.bp.validity' : 'new-item'
    expect(CONFIG_SCHEMAS[kind].safeParse(skeletonBody(kind, key)).success).toBe(true)
  })

  it('carries the chosen key into the body', () => {
    expect(skeletonBody('form', 'my-form')).toMatchObject({ key: 'my-form' })
    expect(skeletonBody('town_rule_setting', 'town.bp.validity')).toMatchObject({
      ruleKey: 'town.bp.validity',
    })
  })

  it('starts a town rule at the default state law gives it', () => {
    expect(skeletonBody('town_rule_setting', 'town.bp.validity')).toMatchObject({ value: 12 })
  })

  it('starts a bounded clock at the clock own length', () => {
    expect(skeletonBody('town_rule_setting', 'nh.pb.notice.mail')).toMatchObject({ value: 10 })
  })

  it('starts a new application type on the building permit with the rules it requires', () => {
    const permit = loadPack().classifications.find((c) => c.key === 'nh.building_permit')
    expect(skeletonBody('application_type', 'new-type')).toMatchObject({
      classification: 'nh.building_permit',
      bindings: permit?.mandatoryRuleKeys,
    })
  })
})
