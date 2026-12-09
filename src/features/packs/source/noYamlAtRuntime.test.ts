import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { filesMatching } from '@/test/sourceScan'

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url))

const RUNTIME_YAML_IMPORT = /(?:from|import)\s*\(?\s*['"](?:yaml|[^'"]*scripts\/[^'"]*)['"]/

const TEMPORARY = [
  'packs/ky/capture.ts',
  'packs/ky/exportYaml.ts',
  'packs/me/capture.ts',
  'packs/me/exportYaml.ts',
  'packs/nh/capture.ts',
  'packs/nh/exportYaml.ts',
]

const NOT_PACK_YAML = ['src/entrypoints/migrateSpreadsheet.ts', 'src/test/packSource.ts']

describe('pack YAML stays out of the app', () => {
  it('reads no YAML at run time', async () => {
    const found = await filesMatching(
      [path.join(ROOT, 'src'), path.join(ROOT, 'packs')],
      RUNTIME_YAML_IMPORT,
    )
    expect(
      found
        .map((file) => path.relative(ROOT, file))
        .filter((file) => !TEMPORARY.includes(file) && !NOT_PACK_YAML.includes(file)),
    ).toEqual([])
  })

  it('detects an import of yaml or of a script', () => {
    expect(
      [
        "import { parse } from 'yaml'",
        "import 'yaml'",
        "const m = await import('yaml')",
        "import { generate } from '../../scripts/packs/generate'",
        "import { generate } from 'zod'",
        "import { parse } from 'yaml-like'",
      ].map((line) => RUNTIME_YAML_IMPORT.test(line)),
    ).toEqual([true, true, true, true, false, false])
  })
})
