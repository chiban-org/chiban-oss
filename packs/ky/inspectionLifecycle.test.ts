import { KY_PACK } from '@packs/ky'
import { describe, expect, it } from 'vitest'
import {
  inspectionLifecycleOf,
  inspectionShape,
  TODAYS_INSPECTION_EDGES,
  TODAYS_INSPECTION_LABELS,
} from '@/test/inspectionLifecycleShape'

describe('the ky inspection lifecycle', () => {
  it('keeps the labels of today and the moves the inspection writers make', () => {
    const lifecycle = inspectionLifecycleOf(KY_PACK)
    expect(lifecycle?.key).toBe('ky.inspection')
    expect(lifecycle && inspectionShape(lifecycle)).toEqual({
      initial: 'requested',
      labels: TODAYS_INSPECTION_LABELS,
      edges: TODAYS_INSPECTION_EDGES,
    })
  })
})
