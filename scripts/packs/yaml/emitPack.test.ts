import { describe, expect, it } from 'vitest'
import { assemblePack } from './assemble'
import { emitPackFiles, type PackLayout } from './emitPack'

const SOURCE = {
  manifest: { id: 'xx', rules: [{ key: 'xx.a' }, { key: 'xx.b' }, { key: 'xx.c' }] },
  labels: { governingBody: 'town council' },
}
const LAYOUT: PackLayout = {
  'manifest.rules': [
    { file: 'rules/a.yaml', items: [{ key: 'xx.a' }, { key: 'xx.b' }] },
    { file: 'rules/b.yaml', items: [{ key: 'xx.c' }] },
  ],
  labels: 'labels.yaml',
}

describe('emitPackFiles', () => {
  it('round trips through assemblePack', () =>
    expect(assemblePack('packs/xx', emitPackFiles(SOURCE, LAYOUT))).toMatchObject({
      ok: true,
      tree: SOURCE,
    }))
  it('writes the files map in layout order', () =>
    expect(emitPackFiles(SOURCE, LAYOUT).get('pack.yaml')).toBe(
      'manifest:\n  id: xx\nfiles:\n  manifest.rules: [rules/a.yaml, rules/b.yaml]\n  labels: labels.yaml\n',
    ))
  it('writes each list file as a list and each part file as its value', () => {
    const files = emitPackFiles(SOURCE, LAYOUT)
    expect([files.get('rules/b.yaml'), files.get('labels.yaml')]).toEqual([
      '- key: xx.c\n',
      'governingBody: town council\n',
    ])
  })
  it('refuses a layout that loses an item', () =>
    expect(() =>
      emitPackFiles(SOURCE, {
        ...LAYOUT,
        'manifest.rules': [{ file: 'rules/a.yaml', items: [{ key: 'xx.a' }] }],
      }),
    ).toThrow('emit: manifest.rules files hold 1 items, the source holds 3'))
  it('refuses a layout whose items differ from the source', () =>
    expect(() =>
      emitPackFiles(SOURCE, {
        ...LAYOUT,
        'manifest.rules': [
          { file: 'rules/a.yaml', items: [{ key: 'xx.a' }, { key: 'xx.c' }] },
          { file: 'rules/b.yaml', items: [{ key: 'xx.b' }] },
        ],
      }),
    ).toThrow('emit: manifest.rules item 1 differs from the source'))
  it('takes layout items that differ from the source only by undefined keys', () =>
    expect(
      emitPackFiles(SOURCE, {
        ...LAYOUT,
        'manifest.rules': [
          { file: 'rules/a.yaml', items: [{ key: 'xx.a', onlyWhen: undefined }, { key: 'xx.b' }] },
          { file: 'rules/b.yaml', items: [{ key: 'xx.c' }] },
        ],
      }).get('rules/a.yaml'),
    ).toBe('- key: xx.a\n- key: xx.b\n'))
  it('refuses a layout path the source does not hold', () =>
    expect(() => emitPackFiles(SOURCE, { portal: 'portal.yaml' })).toThrow(
      'emit: portal is not in the source',
    ))
  it('round trips an empty list part through a list file', () => {
    const source = { ...SOURCE, starters: [] }
    const files = emitPackFiles(source, {
      ...LAYOUT,
      starters: [{ file: 'starters.yaml', items: [] }],
    })
    expect(files.get('starters.yaml')).toBe('[]\n')
    expect(assemblePack('packs/xx', files)).toMatchObject({ ok: true, tree: source })
  })
  it('writes no files map when nothing is mounted', () =>
    expect(emitPackFiles({ docsSlug: 'vellmora' }, {}).get('pack.yaml')).toBe(
      'docsSlug: vellmora\n',
    ))
})
