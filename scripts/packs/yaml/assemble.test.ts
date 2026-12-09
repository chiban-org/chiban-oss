import { describe, expect, it } from 'vitest'
import { assemblePack } from './assemble'

const PACK =
  'manifest:\n  id: xx\nfiles:\n  manifest.rules:\n    - rules/a.yaml\n    - rules/b.yaml\n  labels: labels.yaml\n'
const FILES = new Map([
  ['pack.yaml', PACK],
  ['rules/a.yaml', '- key: xx.a\n- key: xx.b\n'],
  ['rules/b.yaml', '- key: xx.c\n'],
  ['labels.yaml', 'governingBody: town council\n'],
])
const assemble = (files: ReadonlyMap<string, string>) => assemblePack('packs/xx', files)
const ok = (files: ReadonlyMap<string, string>) => {
  const result = assemble(files)
  if (!result.ok) throw new Error(result.issues.join('\n'))
  return result
}
const RULES_ONLY = (list: string) => `manifest:\n  id: xx\nfiles:\n  manifest.rules:\n${list}`

describe('assemblePack', () => {
  it('mounts files in the listed order and drops the files list', () =>
    expect(ok(FILES).tree).toEqual({
      manifest: { id: 'xx', rules: [{ key: 'xx.a' }, { key: 'xx.b' }, { key: 'xx.c' }] },
      labels: { governingBody: 'town council' },
    }))
  it('mounts the same files in another order as another tree', () =>
    expect(
      ok(
        new Map([
          ...FILES,
          [
            'pack.yaml',
            PACK.replace('rules/a.yaml\n    - rules/b.yaml', 'rules/b.yaml\n    - rules/a.yaml'),
          ],
        ]),
      ).tree,
    ).toMatchObject({ manifest: { rules: [{ key: 'xx.c' }, { key: 'xx.a' }, { key: 'xx.b' }] } }))
  it('locates a concatenated item in its own file', () =>
    expect(ok(FILES).provenance.locate(['manifest', 'rules', 2, 'key'], 'value')).toEqual({
      file: 'packs/xx/rules/b.yaml',
      line: 1,
      col: 8,
    }))
  it('falls back to the nearest located ancestor', () =>
    expect(ok(FILES).provenance.locate(['manifest', 'rules', 2, 'citation'], 'value')).toEqual({
      file: 'packs/xx/rules/b.yaml',
      line: 1,
      col: 3,
    }))
  it('locates an inline value in pack.yaml', () =>
    expect(ok(FILES).provenance.locate(['manifest', 'id'], 'value')).toEqual({
      file: 'packs/xx/pack.yaml',
      line: 2,
      col: 7,
    }))
  it('locates a key inside a mounted file', () =>
    expect(ok(FILES).provenance.locate(['labels', 'governingBody'], 'key')).toEqual({
      file: 'packs/xx/labels.yaml',
      line: 1,
      col: 1,
    }))
  it('locates the key of a mount at its files entry and its value in the mounted file', () => {
    const { provenance } = ok(FILES)
    expect([
      provenance.locate(['labels'], 'key'),
      provenance.locate(['labels'], 'value'),
      provenance.locate(['manifest', 'rules'], 'key'),
      provenance.locate(['manifest', 'rules'], 'value'),
    ]).toEqual([
      { file: 'packs/xx/pack.yaml', line: 7, col: 3 },
      { file: 'packs/xx/labels.yaml', line: 1, col: 1 },
      { file: 'packs/xx/pack.yaml', line: 4, col: 3 },
      { file: 'packs/xx/pack.yaml', line: 5, col: 5 },
    ])
  })
  it('mounts an empty list', () =>
    expect(
      ok(
        new Map([
          ['pack.yaml', RULES_ONLY('    - rules/a.yaml\n')],
          ['rules/a.yaml', '[]\n'],
        ]),
      ).tree,
    ).toEqual({ manifest: { id: 'xx', rules: [] } }))
  it('ignores generated files', () =>
    expect(ok(new Map([...FILES, ['generated/source.yaml', 'a: 1 # x\n']])).tree).toMatchObject({
      labels: { governingBody: 'town council' },
    }))
  it('needs pack.yaml', () =>
    expect(assemble(new Map())).toEqual({ ok: false, issues: ['packs/xx: no pack.yaml'] }))
  it('refuses a file that is not listed', () =>
    expect(assemble(new Map([...FILES, ['rules/c.yaml', '- key: xx.d\n']]))).toEqual({
      ok: false,
      issues: ['packs/xx/rules/c.yaml: not listed in pack.yaml files'],
    }))
  it('refuses a listed file that is missing', () =>
    expect(
      assemble(
        new Map([
          ['pack.yaml', RULES_ONLY('    - rules/a.yaml\n    - rules/z.yaml\n')],
          ['rules/a.yaml', '- key: xx.a\n'],
        ]),
      ),
    ).toEqual({
      ok: false,
      issues: ['packs/xx/pack.yaml:6:7 files.manifest.rules.1: no file rules/z.yaml'],
    }))
  it('refuses a file listed twice', () =>
    expect(
      assemble(
        new Map([
          ['pack.yaml', RULES_ONLY('    - rules/a.yaml\n    - rules/a.yaml\n')],
          ['rules/a.yaml', '- key: xx.a\n'],
        ]),
      ),
    ).toEqual({
      ok: false,
      issues: ['packs/xx/pack.yaml:6:7 files.manifest.rules.1: rules/a.yaml is listed twice'],
    }))
  it('refuses a list file that holds no list', () =>
    expect(
      assemble(
        new Map([
          ['pack.yaml', 'manifest:\n  id: xx\nfiles:\n  labels:\n    - labels.yaml\n'],
          ['labels.yaml', 'governingBody: town council\n'],
        ]),
      ),
    ).toEqual({
      ok: false,
      issues: ['packs/xx/labels.yaml:1:1 files.labels: a file listed under a list holds a list'],
    }))
  it('refuses a path set both inline and by a file', () =>
    expect(
      assemble(
        new Map([
          [
            'pack.yaml',
            'manifest:\n  id: xx\n  rules: []\nfiles:\n  manifest.rules:\n    - rules/a.yaml\n',
          ],
          ['rules/a.yaml', '- key: xx.a\n'],
        ]),
      ),
    ).toEqual({
      ok: false,
      issues: [
        'packs/xx/pack.yaml:5:3 files.manifest.rules: manifest.rules is also set in pack.yaml',
      ],
    }))
  it('refuses a mount inside a mounted file', () =>
    expect(
      assemble(
        new Map([
          [
            'pack.yaml',
            'files:\n  manifest: manifest.yaml\n  manifest.rules:\n    - rules/a.yaml\n',
          ],
          ['manifest.yaml', 'id: xx\n'],
          ['rules/a.yaml', '- key: xx.a\n'],
        ]),
      ),
    ).toEqual({
      ok: false,
      issues: [
        'packs/xx/pack.yaml:3:3 files.manifest.rules: inside files.manifest, which is a file',
      ],
    }))
  it('refuses a mount deeper than a manifest key', () =>
    expect(
      assemble(
        new Map([
          ['pack.yaml', 'files:\n  manifest.roles.rules: roles.yaml\n'],
          ['roles.yaml', 'a: b\n'],
        ]),
      ),
    ).toEqual({
      ok: false,
      issues: [
        'packs/xx/pack.yaml:2:3 files.manifest.roles.rules: mount a root key or a manifest key',
      ],
    }))
  it('refuses a pack.yaml or files entry of the wrong shape', () => {
    expect(assemble(new Map([['pack.yaml', '- a\n']]))).toEqual({
      ok: false,
      issues: ['packs/xx/pack.yaml:1:1 pack.yaml: holds a map'],
    })
    expect(assemble(new Map([['pack.yaml', 'files: [a.yaml]\n']]))).toEqual({
      ok: false,
      issues: ['packs/xx/pack.yaml:1:8 files: maps each mounted path to a file or a list of files'],
    })
    expect(assemble(new Map([['pack.yaml', 'files:\n  labels: 7\n']]))).toEqual({
      ok: false,
      issues: ['packs/xx/pack.yaml:2:11 files.labels: names a file or a list of files'],
    })
  })
  it('collects YAML issues from every file before stopping', () =>
    expect(
      assemble(new Map([...FILES, ['rules/a.yaml', 'a: 1 # x\n'], ['rules/b.yaml', 'a: &y 1\n']])),
    ).toMatchObject({
      ok: false,
      issues: [
        expect.stringContaining('packs/xx/rules/a.yaml:1:6 '),
        expect.stringContaining('packs/xx/rules/b.yaml:1:'),
      ],
    }))
})
