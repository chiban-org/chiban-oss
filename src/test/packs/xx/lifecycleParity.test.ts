import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import {
  byLawEdges,
  coreNamedMismatches,
  lifecycleEdges,
  lifecycleOfType,
  sortEdges,
} from '@/test/lifecycleParity'
import { XX_RECORDED_EDGES_OF } from './coreEdges'
import { XX_PACK } from './index'
import { XX_DIRECT_ISSUE_SWITCH } from './permitLifecycle'
import { XX_REFUSAL_LIFECYCLE } from './refusalLifecycle'

const TYPES = XX_PACK.manifest.classifications.filter((c) => c.lifecycleKey !== undefined)

describe('the xx application lifecycles against the core graph', () => {
  it.each(
    TYPES.map((c) => [c.key, c] as const),
  )('gives type %s the same moves as the core graph', (key, type) => {
    const lifecycle = lifecycleOfType(XX_PACK, type)
    const recorded = XX_RECORDED_EDGES_OF[key] ?? []
    expect(lifecycle).toBeDefined()
    expect(
      sortEdges(
        lifecycleEdges(lifecycle ?? XX_REFUSAL_LIFECYCLE, {
          [XX_DIRECT_ISSUE_SWITCH]: recorded.some(
            ([from, to]) => from === 'submitted' && to === 'issued',
          ),
        }),
      ),
    ).toEqual(sortEdges(recorded))
  })

  it('adds only the declared by-law edges', () =>
    expect(sortEdges(byLawEdges(XX_REFUSAL_LIFECYCLE))).toEqual([
      ['submitted', 'refused_by_law'],
      ['under_review', 'refused_by_law'],
    ]))

  it('names a lifecycle for every xx application classification', () =>
    expect(
      XX_PACK.manifest.classifications
        .filter((c) => c.lifecycleKey === undefined && c.lifecycleBy === undefined)
        .map((c) => c.key),
    ).toEqual([]))

  it('gives every core-named state its core category', () =>
    expect(coreNamedMismatches(XX_PACK)).toEqual([]))

  it('validates', () => {
    const parsed = PackManifestSchema.safeParse(XX_PACK.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })
})
