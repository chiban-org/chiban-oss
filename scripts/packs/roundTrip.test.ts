import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type { AppealRoute, StatePack } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema/manifest'
import { packPartIssues } from '@/features/packs/schema/packPartIssues'
import { sourceOf } from '@/features/packs/source/sourceOf'
import { PackSourceSchema } from '@/features/packs/source/sourceSchema'
import { codeFor, dataOf } from '@/test/packSource'
import { XX_VOCABULARY_PACKS } from '@/test/packs/xx/vocabularyPacks'
import { XX_YAML_PACK } from '@/test/packYaml/xxYamlPack'
import { defaultLayout } from './layout'
import { loadPackFiles } from './loadPackFiles'
import { emitPackFiles } from './yaml/emitPack'
import { keyDrift } from './yaml/keyDrift'

const EXCLUDES_UNDECLARED =
  'appealRoute xx.admin_to_board: excludedClassifications names xx.excluded, which the pack does not declare'
const INVALID_ON_PURPOSE =
  'lifecycle xx.map_amendment@2: drops transition recommend, which version 1 names in overrideAgainst of final_action'
const REFUSED = [
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  EXCLUDES_UNDECLARED,
  INVALID_ON_PURPOSE,
  EXCLUDES_UNDECLARED,
]

const PHASE_SIX_ROUTE_FIELDS = [
  'body',
  'parentLifecycles',
  'findingKinds',
  'when.decisionClass',
  'windowStartsFrom',
]

function generatorRefusal(pack: StatePack): string | null {
  const manifest = PackManifestSchema.safeParse(pack.manifest)
  if (!manifest.success) return manifest.error.issues[0]?.message ?? 'the manifest does not parse'
  return packPartIssues(manifest.data, pack)[0]?.message ?? null
}

function fieldSet(route: AppealRoute, field: string): boolean {
  const value = field
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        typeof node === 'object' && node !== null
          ? new Map(Object.entries(node)).get(key)
          : undefined,
      route,
    )
  return value !== undefined
}

const LOADABLE = XX_VOCABULARY_PACKS.filter((pack) => generatorRefusal(pack) === null)
const REFUSED_PACKS = XX_VOCABULARY_PACKS.filter((pack) => generatorRefusal(pack) !== null)

describe('xx packs through YAML', () => {
  it('skips exactly the xx packs the generator refuses', () =>
    expect(
      XX_VOCABULARY_PACKS.filter((pack) => generatorRefusal(pack) !== null).map(generatorRefusal),
    ).toEqual(REFUSED))

  it.each(
    REFUSED_PACKS.map((pack, i) => [`${i}:${pack.manifest.id}`, pack] as const),
  )('the generator refuses xx pack %s with the same message', (_name, pack) => {
    const code = codeFor(pack)
    const files = emitPackFiles(sourceOf(pack, code, {}), defaultLayout(pack))
    expect(loadPackFiles('packs/xx', files, code)).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: expect.arrayContaining([expect.stringContaining(String(generatorRefusal(pack)))]),
        },
      },
    })
  })

  it.each(
    [...LOADABLE, XX_YAML_PACK].map((pack, i) => [`${i}:${pack.manifest.id}`, pack] as const),
  )('xx pack %s survives YAML', (_name, pack) => {
    const code = codeFor(pack)
    const source = sourceOf(pack, code, {})
    const result = loadPackFiles('packs/xx', emitPackFiles(source, defaultLayout(pack)), code)
    if (!result.ok) throw result.error
    expect(result.source).toStrictEqual(source)
    expect(dataOf(result.pack)).toStrictEqual(dataOf(pack))
  })

  it.each<[string, StatePack]>([
    ['nh', packById('nh')],
    ['me', packById('me')],
    ['ky', packById('ky')],
    ['xx yaml', XX_YAML_PACK],
    ...LOADABLE.map((p, i): [string, StatePack] => [`xx ${i}`, p]),
  ])('%s writes every key the schema keeps, and no other', (_id, pack) => {
    const source = sourceOf(pack, codeFor(pack), {})
    expect(keyDrift(source, PackSourceSchema.parse(source))).toEqual({ dropped: [], added: [] })
  })

  it('carries the parts no glob pack exercises', () => {
    expect(XX_YAML_PACK.starters).toHaveLength(1)
    expect(
      XX_YAML_PACK.ruleTransitions.map((t) => [t.onlyClocks !== undefined, typeof t.remediation]),
    ).toEqual([[true, 'function']])
    expect(
      PHASE_SIX_ROUTE_FIELDS.filter((f) => !XX_YAML_PACK.appealRoutes.some((r) => fieldSet(r, f))),
    ).toEqual([])
  })
})
