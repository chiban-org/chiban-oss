import { describe, expect, it } from 'vitest'
import type { Lifecycle, LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { XX_LIEN_PACK } from './finesLien'
import { issuesOf } from './helpers'
import { XX_ACT_54, XX_GUARANTEES } from './stepsGuarantee'

const POST_ON_LIEN: LifecycleTransition = {
  key: 'post_lien_guarantee',
  label: 'Post a guarantee against the lien',
  from: 'recorded',
  action: { type: 'performance_guarantee' },
  actors: ['official'],
  citation: XX_ACT_54,
}

function lienWith(move: LifecycleTransition): PackManifest {
  const manifest = XX_LIEN_PACK.manifest
  const change = (l: Lifecycle): Lifecycle =>
    l.key === 'xx.lien' ? { ...l, transitions: [...l.transitions, move] } : l
  return { ...manifest, lifecycles: (manifest.lifecycles ?? []).map(change) }
}

describe('a step that needs a document of the case', () => {
  it('accepts a guarantee posted on an application', () =>
    expect(issuesOf(XX_GUARANTEES.manifest)).toEqual([]))

  it('refuses a guarantee posted on a case kind that keeps no documents', () =>
    expect(issuesOf(lienWith(POST_ON_LIEN))).toEqual([
      'Lifecycle xx.lien@1 move post_lien_guarantee is a performance_guarantee step, whose document_id field takes a document of the case, but a recorded_instrument case keeps no documents.',
    ]))
})
