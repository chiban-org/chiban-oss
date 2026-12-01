import { describe, expect, it } from 'vitest'
import { localOptionChanges } from '@/features/localOptions/historyLabels'
import { packById } from '@/features/packs/registry'

const ME = packById('me').manifest.localOptions
const NH = packById('nh').manifest.localOptions

describe('localOptionChanges', () => {
  it('labels and orders a Maine change as the building program history did', () => {
    const before = {
      key: 'default',
      values: { building_permits: true, building_code_choice: 'me.code.mubc' },
      facts: { residents: 3000 },
    }
    const after = {
      key: 'default',
      values: { building_permits: false, building_code_choice: null },
      facts: { residents: 3100 },
    }
    expect(localOptionChanges(before, after, ME).map((c) => [c.label, c.before, c.after])).toEqual([
      ['Code choice', 'me.code.mubc', 'nothing'],
      ['Permits enabled', 'Yes', 'No'],
      ['Residents', '3000', '3100'],
    ])
  })

  it('labels an NH change with the pack history labels', () => {
    const before = {
      key: 'default',
      values: { building_permits: true, building_code_choice: 'state_code' },
      facts: {},
    }
    const after = {
      key: 'default',
      values: { building_permits: false, building_code_choice: 'state_code' },
      facts: {},
    }
    expect(localOptionChanges(before, after, NH).map((c) => c.label)).toEqual(['Permits enabled'])
  })

  it('falls back to the option label when the pack gives no history label', () => {
    const decl = {
      ...NH,
      options: NH.options.map((option) => {
        const { historyLabel: _dropped, ...rest } = option
        return rest
      }),
    }
    const before = { key: 'default', values: { building_permits: true }, facts: {} }
    const after = { key: 'default', values: { building_permits: false }, facts: {} }
    expect(localOptionChanges(before, after, decl)[0]?.label).toBe(
      'The town issues building permits',
    )
  })

  it('reports no residents change when a missing population is saved back as null', () => {
    const before = {
      key: 'default',
      values: { building_permits: true, building_code_choice: 'me.code.mubc' },
      facts: {},
    }
    const after = {
      key: 'default',
      values: { building_permits: false, building_code_choice: 'me.code.mubc' },
      facts: { residents: null },
    }
    expect(localOptionChanges(before, after, ME).map((c) => [c.label, c.before, c.after])).toEqual([
      ['Permits enabled', 'Yes', 'No'],
    ])
  })

  it('still reports a population entered where none was stored', () => {
    const before = { key: 'default', values: { building_permits: true }, facts: {} }
    const after = { key: 'default', values: { building_permits: true }, facts: { residents: 3100 } }
    expect(localOptionChanges(before, after, ME).map((c) => [c.label, c.before, c.after])).toEqual([
      ['Residents', 'nothing', '3100'],
    ])
  })
})
