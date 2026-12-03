import { describe, expect, it } from 'vitest'
import { acceptanceOf } from '@/features/boards/acceptanceStep'
import { legislativeBoardKindOf } from '@/features/boards/legislativeBoard'
import { PackManifestSchema, type ProceedingClassification } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_CLASSIFICATION_KEY } from '@/test/packs/xx/mapAmendmentRules'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withClassification(patch: Partial<ProceedingClassification>): unknown {
  const manifest = XX_MAP_AMENDMENT.manifest
  return {
    ...manifest,
    classifications: manifest.classifications.map((c) =>
      c.key === XX_MA_CLASSIFICATION_KEY ? { ...c, ...patch } : c,
    ),
  }
}

describe('a classification with a legislative body', () => {
  it('accepts the xx map amendment variant', () =>
    expect(issuesOf(XX_MAP_AMENDMENT.manifest)).toEqual([]))

  it('refuses a legislative board kind that is not a legislative type', () =>
    expect(issuesOf(withClassification({ legislativeBoardKind: 'review_panel' }))).toContain(
      'classification xx.map_amendment: legislativeBoardKind review_panel is not a legislative board type',
    ))

  it('refuses a legislative type as the deciding board', () =>
    expect(issuesOf(withClassification({ boardKind: 'council' }))).toContain(
      'classification xx.map_amendment: boardKind council is a legislative board type',
    ))

  it('refuses staff acceptance without a planning board', () =>
    expect(issuesOf(withClassification({ boardKind: 'review_panel' }))).toContain(
      'classification xx.map_amendment: acceptance staff needs a planning board',
    ))

  it('defaults acceptance to a board vote', () =>
    expect(acceptanceOf(XX_PACK.manifest.classifications[0])).toBe('board_vote'))

  it('reads the legislative board kind', () => {
    const ma = XX_MAP_AMENDMENT.manifest.classifications.find(
      (c) => c.key === XX_MA_CLASSIFICATION_KEY,
    )
    expect(legislativeBoardKindOf(ma)).toBe('council')
    expect(acceptanceOf(ma)).toBe('staff')
    expect(legislativeBoardKindOf(XX_PACK.manifest.classifications[0])).toBeNull()
  })
})
