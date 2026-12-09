import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'
import { packById, withPackForTest } from '@/features/packs/registry'
import { sourceOf } from '@/features/packs/source/sourceOf'
import type { PackSourceInput } from '@/features/packs/source/sourceSchema'
import { codeFor, dataOf, emitToTemp, packYamlFiles } from '@/test/packSource'
import { XX_PACK } from '@/test/packs/xx'
import { XX_YAML_STARTER } from '@/test/packYaml/xxYamlPack'
import { artifactIssues, generate, packFolders } from './generate'
import { defaultLayout } from './layout'
import { loadPackFiles } from './loadPackFiles'
import { artifactText } from './writeArtifact'
import { emitPackFiles } from './yaml/emitPack'
import { emitYaml } from './yaml/emitYaml'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const CODE = codeFor(XX_PACK)
const EMITTED = emitPackFiles(sourceOf(XX_PACK, CODE, {}), defaultLayout(XX_PACK))
const emitted = (file: string): string => EMITTED.get(file) ?? ''

const ARTICLE_LINE = 6
const LABELS_WITH_BAD_ARTICLE = emitted('labels.yaml').replace(
  'plural: Open Records inquiries\n  article: an',
  'plural: Open Records inquiries\n  article: the',
)
const TYPO_LINE = 2
const RULES_WITH_TYPO = emitted('rules.yaml').replace(
  /^- kind: clock\n/,
  '- kind: clock\n  satisfiedby: [decided]\n',
)
const CLASSIFICATIONS_WITHOUT_HEARING = emitted('classifications.yaml').replace(
  '  hearing: required\n',
  '',
)
const TARGET_LINE = 106
const LIFECYCLES_WITH_BAD_TARGET = emitted('lifecycles.yaml').replace(
  '    - key: revoke\n      label: Revoke\n      from: issued\n      to: closed\n',
  '    - key: revoke\n      label: Revoke\n      from: issued\n      to: nowhere\n',
)
const PACK_WITH_HOLIDAYS = (key: string): string =>
  emitted('pack.yaml').replace('holidays: xx.holidays\n', `holidays: ${key}\n`)
const STARTERS_WITH_BAD_DOCUMENT = emitYaml([
  {
    ...XX_YAML_STARTER,
    applicationType: {
      ...XX_YAML_STARTER.applicationType,
      classification: 'xx.board_variance',
      bindings: [],
      documents: [
        {
          key: 'wetlands_permit',
          label: 'State wetlands permit',
          stage: 'to_file',
          waivable: false,
          stateOrFederalPermit: true,
        },
      ],
    },
  },
])
const STARTERS_WITH_UNDECLARED_CLASSIFICATION = emitYaml([
  {
    ...XX_YAML_STARTER,
    applicationType: { ...XX_YAML_STARTER.applicationType, classification: 'nh.building_permit' },
  },
])

const loadXx = (patch: Record<string, string> = {}) => {
  const files = new Map([...EMITTED, ...Object.entries(patch)])
  return loadPackFiles('packs/xx', files, CODE)
}

const temps: string[] = []
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true })
})

function tempPacksRoot(folders: Record<string, Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'packs-generate-'))
  temps.push(root)
  for (const [id, files] of Object.entries(folders)) {
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(root, 'packs', id, file)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, text)
    }
  }
  return root
}

describe('loading a pack folder', () => {
  it('loads the xx pack from YAML equal to the TypeScript pack', () => {
    const result = loadXx()
    if (!result.ok) throw result.error
    expect(dataOf(result.pack)).toStrictEqual(dataOf(XX_PACK))
  })
  it('fails as a bad manifest does, naming the file, line and field', () =>
    expect(loadXx({ 'labels.yaml': LABELS_WITH_BAD_ARTICLE })).toMatchObject({
      ok: false,
      error: {
        id: ErrorIds.PACK_INVALID,
        message: 'The jurisdiction pack failed its schema',
        context: {
          issues: [
            expect.stringMatching(
              new RegExp(
                `^packs/xx/labels\\.yaml:${ARTICLE_LINE}:12 labels\\.recordsRequest\\.article: `,
              ),
            ),
          ],
        },
      },
    }))
  it('names an unknown key at its line', () =>
    expect(loadXx({ 'rules.yaml': RULES_WITH_TYPO })).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: [`packs/xx/rules.yaml:${TYPO_LINE}:3 manifest.rules.0.satisfiedby: unknown key`],
        },
      },
    }))
  it('locates a pathless lifecycle issue at its transition', () =>
    expect(loadXx({ 'lifecycles.yaml': LIFECYCLES_WITH_BAD_TARGET })).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: [
            expect.stringMatching(
              new RegExp(`^packs/xx/lifecycles\\.yaml:${TARGET_LINE}:\\d+ lifecycle `),
            ),
          ],
        },
      },
    }))
  it('names a missing code key with its line', () =>
    expect(loadXx({ 'pack.yaml': PACK_WITH_HOLIDAYS('xx.no_such') })).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: [
            expect.stringMatching(
              /^packs\/xx\/pack\.yaml:\d+:\d+ holidays: no holidays function xx\.no_such$/,
            ),
          ],
        },
      },
    }))
  it('refuses a key the contract would default', () =>
    expect(loadXx({ 'classifications.yaml': CLASSIFICATIONS_WITHOUT_HEARING })).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: [
            'packs/xx/classifications.yaml:1:3 manifest.classifications.0.hearing: missing; the contract defaults it, so the pack writes it',
          ],
        },
      },
    }))
  it('checks starters against the loaded pack, whichever pack is active', () => {
    const load = () => loadXx({ 'starters.yaml': STARTERS_WITH_BAD_DOCUMENT })
    const underNh = withPackForTest(packById('nh'), load)
    expect(underNh).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: [
            expect.stringMatching(
              /^packs\/xx\/starters\.yaml:\d+:\d+ starters\.0\.applicationType\.documents\.0\.stage: /,
            ),
          ],
        },
      },
    })
    expect(withPackForTest(packById('ky'), load)).toEqual(underNh)
  })
  it('checks a starter classification against the loaded pack', () =>
    expect(
      withPackForTest(packById('nh'), () =>
        loadXx({ 'starters.yaml': STARTERS_WITH_UNDECLARED_CLASSIFICATION }),
      ),
    ).toMatchObject({
      ok: false,
      error: {
        context: {
          issues: [
            expect.stringMatching(
              /^packs\/xx\/starters\.yaml:\d+:\d+ starters\.0\.applicationType\.classification: Choose a classification the state pack declares\.$/,
            ),
          ],
        },
      },
    }))
})

describe('the artifact', () => {
  it('orders the root and manifest keys by the schema', () => {
    const source = sourceOf(XX_PACK, CODE, {})
    const { labels, ...rest } = source
    const { rules, ...manifest } = source.manifest
    const reordered = { labels, ...rest, manifest: { rules, ...manifest } }
    expect(artifactText(reordered)).toBe(artifactText(source))
  })
  it('generates from YAML the artifact the capture writes', () => {
    const result = loadXx()
    if (!result.ok) throw result.error
    expect(artifactText(result.source)).toBe(artifactText(sourceOf(XX_PACK, CODE, {})))
  })
  it('types the artifact as the source input', () =>
    expectTypeOf<
      typeof import('../../packs/xx-fixture/generated/source.json')['default']
    >().toEqualTypeOf<PackSourceInput>())
})

describe('pnpm packs:generate', () => {
  it('writes nothing when a pack fails, even one listed after it', async () => {
    const root = tempPacksRoot({
      good: emitToTemp(XX_PACK),
      worse: { ...emitToTemp(XX_PACK), 'labels.yaml': LABELS_WITH_BAD_ARTICLE },
    })
    expect(await generate(root)).toEqual({
      exitCode: 1,
      out: [],
      err: [
        'packs/worse/labels.yaml:6:12 labels.recordsRequest.article: Invalid option: expected one of "a"|"an"',
      ],
    })
    expect(existsSync(path.join(root, 'packs/good/generated'))).toBe(false)
  })
  it('writes every artifact when every pack loads, and fails one gone stale', async () => {
    const root = tempPacksRoot({
      good: emitToTemp(XX_PACK),
      plain: { 'code.ts': 'export const PACK_CODE = null\n' },
    })
    expect(await generate(root)).toEqual({
      exitCode: 0,
      out: ['wrote packs/good/generated/source.json'],
      err: [],
    })
    expect(await artifactIssues(root, 'good')).toEqual([])
    writeFileSync(
      path.join(root, 'packs/good/labels.yaml'),
      emitted('labels.yaml').replace('governingBody: town council', 'governingBody: city council'),
    )
    expect(await artifactIssues(root, 'good')).toEqual([
      'packs/good/generated/source.json is stale; run pnpm packs:generate',
    ])
  })
  it('lists the files pack.yaml mounts for a part', () => {
    const folder = path.join(tempPacksRoot({ good: emitToTemp(XX_PACK) }), 'packs/good')
    expect([
      packYamlFiles(folder, 'manifest.rules'),
      packYamlFiles(folder, 'labels'),
      packYamlFiles(folder, 'portal'),
    ]).toEqual([['rules.yaml'], ['labels.yaml'], []])
  })
  it.each(
    packFolders(ROOT).map((id) => [id] as const),
  )('packs/%s/generated/source.json matches its YAML', async (id) =>
    expect(await artifactIssues(ROOT, id)).toEqual([]))
})
