import { describe, expect, it } from 'vitest'

const MODULES = [
  'clockExtensions',
  'clockStarts',
  'clockEvents',
  'refunds',
  'feeLines',
  'fines',
  'otherCases',
  'caseFacts',
  'ruleReach',
  'votes',
  'steps',
  'links',
] as const

type SchemaModule = typeof import('@/features/packs/schema/vocabulary/clockExtensions')
type KeysModule = typeof import('@/features/lifecycle/vocabulary/clockExtensions/keys')
type IndexModule = typeof import('@/features/lifecycle/vocabulary/clockExtensions/index')

async function modulesFirst() {
  const schemas: SchemaModule[] = []
  const keys: KeysModule[] = []
  const indexes: IndexModule[] = []
  for (const name of MODULES) {
    indexes.push((await import(`./${name}/index.ts`)) as IndexModule)
    keys.push((await import(`./${name}/keys.ts`)) as KeysModule)
    schemas.push((await import(`../../packs/schema/vocabulary/${name}.ts`)) as SchemaModule)
  }
  return {
    schemas,
    keys,
    indexes,
    effects: (await import('@/features/lifecycle/effects/registry')).EFFECTS,
    steps: (await import('@/features/lifecycle/steps/registry')).STEP_TYPES,
    aggregated: await import('@/features/lifecycle/vocabulary/keys'),
    schema: await import('@/features/packs/schema'),
    vocabulary: await import('@/features/packs/schema/vocabulary'),
  }
}

describe('the vocabulary modules loaded before the registries', () => {
  it('reach every schema slot', async () => {
    const { schemas, schema, vocabulary } = await modulesFirst()
    const count = (slot: (m: SchemaModule) => readonly unknown[]) =>
      schemas.reduce((n, m) => n + slot(m).length, 0)
    expect(vocabulary.VOCABULARY_FACTS).toHaveLength(count((m) => m.FACTS))
    expect(vocabulary.VOCABULARY_FACT_NAMES).toHaveLength(count((m) => m.FACT_NAMES))
    expect(vocabulary.VOCABULARY_LENGTHS).toHaveLength(count((m) => m.LENGTHS))
    const ruleFields = Object.keys(schema.ClockRuleSchema.shape)
    const manifestFields = Object.keys(schema.PackManifestSchema.shape)
    for (const m of schemas) {
      expect(ruleFields).toEqual(expect.arrayContaining(Object.keys(m.CLOCK_RULE_FIELDS)))
      expect(manifestFields).toEqual(expect.arrayContaining(Object.keys(m.MANIFEST_FIELDS)))
    }
  })

  it('reach every step and effect', async () => {
    const { keys, indexes, aggregated, steps, effects } = await modulesFirst()
    expect(aggregated.VOCABULARY_STEP_KEYS).toHaveLength(
      keys.reduce((n, m) => n + m.STEP_KEYS.length, 0),
    )
    expect(aggregated.VOCABULARY_EFFECT_KEYS).toHaveLength(
      keys.reduce((n, m) => n + m.EFFECT_KEYS.length, 0),
    )
    const registered = (registry: object, defs: object) => {
      const byKey = new Map(Object.entries(registry))
      return Object.entries(defs).every(([key, def]) => byKey.get(key) === def)
    }
    for (const m of indexes) {
      expect(registered(steps, m.STEPS)).toBe(true)
      expect(registered(effects, m.EFFECTS)).toBe(true)
    }
  })
})
