import { describe, expect, it } from 'vitest'
import { integrationScope } from './integrationScope'

describe('integration scope for a push', () => {
  it('runs nothing when the push only touches docs, agent notes or end-to-end specs', () => {
    expect(
      integrationScope([
        'CLAUDE.md',
        'packs/CLAUDE.md',
        'docs/notes.md',
        '.claude/settings.json',
        'e2e/boards/agenda.spec.ts',
      ]),
    ).toEqual({ kind: 'none' })
  })

  it('runs nothing for an empty push', () => {
    expect(integrationScope([])).toEqual({ kind: 'none' })
  })

  it('runs the tests related to changed TypeScript sources, leaving the demo seed tests to the full gate', () => {
    expect(
      integrationScope(['src/features/fees/assess.ts', 'packs/me/holidays.ts', 'README.md']),
    ).toEqual({
      kind: 'related',
      files: ['packs/me/holidays.ts', 'src/features/fees/assess.ts'],
      includeDemoSeed: false,
    })
  })

  it.each([
    'src/features/demo/seedHearings.ts',
    'scripts/seedDemo.ts',
  ])('keeps the demo seed tests when %s changes', (path) => {
    expect(integrationScope(['src/features/fees/assess.ts', path])).toEqual({
      kind: 'related',
      files: [path, 'src/features/fees/assess.ts'].sort(),
      includeDemoSeed: true,
    })
  })

  it.each([
    'drizzle/0190_new_table.sql',
    'drizzle/meta/_journal.json',
    'src/test/fixtures/documents/scan.pdf',
    '.env.example',
    'docs-site/docs/reports-and-export/export-format.md',
    'package.json',
    'pnpm-lock.yaml',
    'vitest.config.ts',
    'vitest.globalSetup.ts',
    'vitest.classify.ts',
    'vitest.setup.ts',
    'drizzle.config.ts',
  ])('runs everything when %s changes, since tests read it outside the import graph', (path) => {
    expect(integrationScope(['src/features/fees/assess.ts', path])).toEqual({ kind: 'full' })
  })
})
