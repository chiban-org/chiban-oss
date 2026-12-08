import { ME_PACK } from '@packs/me'
import { describe, expect, it } from 'vitest'
import {
  inspectionLifecycleOf,
  inspectionShape,
  TODAYS_INSPECTION_EDGES,
  TODAYS_INSPECTION_LABELS,
} from '@/test/inspectionLifecycleShape'

describe('the me inspection lifecycle', () => {
  it('keeps the labels of today and the moves the inspection writers make', () => {
    const lifecycle = inspectionLifecycleOf(ME_PACK)
    expect(lifecycle?.key).toBe('me.inspection')
    expect(lifecycle && inspectionShape(lifecycle)).toEqual({
      initial: 'requested',
      labels: TODAYS_INSPECTION_LABELS,
      edges: TODAYS_INSPECTION_EDGES,
    })
  })
})
