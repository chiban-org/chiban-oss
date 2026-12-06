import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  lifecycleForClassification,
  pinnedLifecycle,
  stateOf,
  transitionOf,
} from './pinnedLifecycle'

describe('pinned lifecycle', () => {
  it('finds the classification lifecycle', () => {
    expect(lifecycleForClassification(XX_LIFECYCLE.manifest, 'xx.site_review')?.key).toBe(
      'xx.review_process',
    )
    expect(lifecycleForClassification(XX_LIFECYCLE.manifest, 'xx.building_permit')?.key).toBe(
      'xx.permit',
    )
    expect(() => pinnedLifecycle(XX_LIFECYCLE.manifest, 'xx.review_process', 2)).toThrow(
      'No such lifecycle version',
    )
  })

  it('reads states and transitions of a pinned version', () => {
    const lifecycle = pinnedLifecycle(XX_LIFECYCLE.manifest, 'xx.review_process', 1)
    expect(stateOf(lifecycle, 'turned_down').category).toBe('closed_denied')
    expect(() => stateOf(lifecycle, 'nowhere')).toThrow('No such lifecycle state')
    expect(transitionOf(lifecycle, 'decide')?.actors).toEqual(['land_board'])
    expect(transitionOf(lifecycle, 'nope')).toBeNull()
  })

  it('parses the xx lifecycle pack', () =>
    expect(PackManifestSchema.safeParse(XX_LIFECYCLE.manifest).success).toBe(true))
})
