import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { decidedByText, renderStarterCatalog } from './starterCatalog'

function xxWithStarterIn(classification: string): StatePack {
  const [starter] = NH_PACK.starters
  if (starter === undefined) throw new Error('NH has no starters')
  return {
    ...XX_PACK,
    starters: [{ ...starter, applicationType: { ...starter.applicationType, classification } }],
  }
}

describe('renderStarterCatalog', () => {
  it('groups a starter under the fictional appeals board type and names it', () =>
    withPackForTest(xxWithStarterIn('xx.board_variance'), () => {
      const page = renderStarterCatalog()
      expect(page).toContain('## Vellmora Review Panel applications')
      expect(page).toContain('The Vellmora Review Panel decides it.')
    }))

  it('says a town board hears it when the board type does not decide applications', () =>
    withPackForTest(XX_PACK, () => {
      const [classification] = XX_PACK.manifest.classifications
      if (classification === undefined) throw new Error('xx has no classifications')
      expect(decidedByText({ ...classification, boardKind: 'tree_council' })).toBe(
        'A town board hears it.',
      )
      expect(decidedByText({ ...classification, boardKind: 'review_panel' })).toBe(
        'The Vellmora Review Panel decides it.',
      )
      expect(decidedByText({ ...classification, boardKind: null })).toBe('No board hears it.')
    }))
})
