import { describe, expect, it } from 'vitest'
import { loadSections, sectionErrors } from './pageText'

describe('sectionErrors', () => {
  it('lists every section that failed to load, by file and title', async () => {
    const sections = await loadSections([
      ['Fine', () => [['ok']]],
      [
        'Broken',
        () => {
          throw new TypeError('no such rule')
        },
      ],
    ])
    expect(sectionErrors('applications/A-1.txt', sections)).toEqual([
      'applications/A-1.txt: Broken: no such rule',
    ])
  })

  it('lists nothing when every section loaded', async () => {
    const sections = await loadSections([['Fine', () => [['ERROR', 'text that merely says so']]]])
    expect(sectionErrors('a.txt', sections)).toEqual([])
  })
})
