import { describe, expect, it } from 'vitest'
import { editorContext } from '@/features/config/editorContext'
import { packById, withPackForTest } from '@/features/packs/registry'

describe('the agencies the settings editor receives from the server', () => {
  it('lists the active pack agencies', () => {
    expect(withPackForTest(packById('nh'), () => editorContext().agencies)).toEqual([
      { key: 'nh_des', label: 'NH Department of Environmental Services', scope: 'regional' },
    ])
    expect(withPackForTest(packById('me'), () => editorContext().agencies)).toEqual([
      { key: 'me_dep', label: 'Maine Department of Environmental Protection', scope: 'regional' },
    ])
  })
})
