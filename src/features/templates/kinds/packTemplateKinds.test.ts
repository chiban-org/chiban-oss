import { describe, expect, it } from 'vitest'
import { packById, withPackForTest } from '@/features/packs/registry'
import { templateKindsForPack } from '@/features/templates/kinds/packTemplateKinds'
import { TEMPLATE_KINDS } from '@/features/templates/templateSchema'
import { XX_CITATION } from '@/test/packs/xx/citation'

const CITATION_KINDS: readonly string[] = ['citation', 'citation_final_order']

describe('template kinds offered by the pack', () => {
  it.each(['nh', 'me'])('offers %s no citation kinds', (id) =>
    withPackForTest(packById(id), () => {
      expect(templateKindsForPack()).toEqual(
        TEMPLATE_KINDS.filter((k) => !CITATION_KINDS.includes(k)),
      )
    }))

  it('offers the citation kind when the pack has a citation rule', () =>
    withPackForTest(XX_CITATION, () => {
      expect(templateKindsForPack()).toContain('citation')
      expect(templateKindsForPack()).toContain('citation_final_order')
    }))
})
