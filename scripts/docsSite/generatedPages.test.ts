import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { generatedPages } from './pages'
import { renderStarterCatalog } from './starterCatalog'
import { renderClocks } from './stateDeadlines'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

const STATE_PAGE_NAMES = ['clocks.md', 'holidays.md', 'other-rules.md', 'starters.md']

const WAVE_F_MERGE = '34c51bb1'
const STATE_DOCS_SLUGS = ['new-hampshire', 'maine', 'kentucky']
const STATE_PAGES = STATE_DOCS_SLUGS.flatMap((slug) =>
  STATE_PAGE_NAMES.map((name) => `docs-site/docs/state-packs/${slug}/_generated/${name}`),
)
const FRONT_MATTER_END = '\n---\n'

function bodyOf(text: string): string {
  return text.slice(text.indexOf(FRONT_MATTER_END) + FRONT_MATTER_END.length)
}

function sourcesOf(text: string): string[] {
  return text
    .slice(0, text.indexOf(FRONT_MATTER_END))
    .split('\n')
    .filter((line) => line.startsWith('  - '))
    .map((line) => String(JSON.parse(line.slice('  - '.length))))
}

function atWaveF(relative: string): string {
  return execFileSync('git', ['show', `${WAVE_F_MERGE}:${relative}`], {
    cwd: ROOT,
    encoding: 'utf8',
  })
}

describe('generated documentation pages', () => {
  it.each(
    generatedPages().map((page) => [page.path, page] as const),
  )('%s matches what pnpm docs:generate writes', (relative, page) => {
    const target = path.join(ROOT, relative)
    expect(existsSync(target), `${relative} is missing; run pnpm docs:generate`).toBe(true)
    expect(readFileSync(target, 'utf8'), `${relative} is stale; run pnpm docs:generate`).toBe(
      page.render(),
    )
  })

  it('marks every generated page as generated in its front matter', () => {
    for (const page of generatedPages()) {
      const text = page.render()
      expect(text.startsWith('---\n'), page.path).toBe(true)
      expect(text.split('\n---\n')[0], page.path).toContain('generated: true')
    }
  })

  it.each(['nh', 'me', 'ky'])('%s pages name only sources that exist', (id) =>
    withPackForTest(packById(id), () => {
      for (const page of generatedPages().filter((p) => p.path.includes('/state-packs/')))
        for (const source of sourcesOf(page.render()))
          expect(existsSync(path.join(ROOT, source)), `${page.path}: ${source}`).toBe(true)
    }))

  it('changes only the front matter of the state pages', () => {
    for (const relative of STATE_PAGES)
      expect(bodyOf(readFileSync(path.join(ROOT, relative), 'utf8')), relative).toBe(
        bodyOf(atWaveF(relative)),
      )
  })

  it('renders the same text twice', () => {
    for (const page of generatedPages()) expect(page.render(), page.path).toBe(page.render())
  })

  it.each(
    withPackForTest(packById('me'), () =>
      generatedPages()
        .filter((page) => page.path.includes('/state-packs/'))
        .map((page) => [page.path] as const),
    ),
  )('%s matches what CHIBAN_PACK=me pnpm docs:generate writes', (relative) => {
    const target = path.join(ROOT, relative)
    expect(
      existsSync(target),
      `${relative} is missing; run CHIBAN_PACK=me pnpm docs:generate`,
    ).toBe(true)
    const rendered = withPackForTest(packById('me'), () =>
      generatedPages()
        .find((page) => page.path === relative)
        ?.render(),
    )
    expect(
      readFileSync(target, 'utf8'),
      `${relative} is stale; run CHIBAN_PACK=me pnpm docs:generate`,
    ).toBe(rendered)
  })

  it.each(
    withPackForTest(packById('ky'), () =>
      generatedPages()
        .filter((page) => page.path.includes('/state-packs/'))
        .map((page) => [page.path] as const),
    ),
  )('%s matches what CHIBAN_PACK=ky pnpm docs:generate writes', (relative) => {
    const target = path.join(ROOT, relative)
    expect(
      existsSync(target),
      `${relative} is missing; run CHIBAN_PACK=ky pnpm docs:generate`,
    ).toBe(true)
    const rendered = withPackForTest(packById('ky'), () =>
      generatedPages()
        .find((page) => page.path === relative)
        ?.render(),
    )
    expect(
      readFileSync(target, 'utf8'),
      `${relative} is stale; run CHIBAN_PACK=ky pnpm docs:generate`,
    ).toBe(rendered)
  })

  it('writes the Kentucky pages under the kentucky folder', () => {
    withPackForTest(packById('ky'), () => {
      const state = generatedPages().filter((page) => page.path.includes('/state-packs/'))
      expect(state.map((page) => path.basename(page.path)).sort()).toEqual(STATE_PAGE_NAMES)
      for (const page of state) {
        expect(
          page.path.startsWith('docs-site/docs/state-packs/kentucky/_generated/'),
          page.path,
        ).toBe(true)
      }
    })
  })

  it('counts a continuous lead on every calendar day and never moves it', () => {
    const clocks = withPackForTest(packById('ky'), () => renderClocks())
    const sign = clocks
      .split('\n### ')
      .find((block) => block.startsWith('Sign notice of a map amendment hearing\n'))
    expect(sign).toContain('every day counted')
    expect(sign).not.toContain('moves to the next business day')
  })

  it('lists the plumbing inspector starters in their own group and not with local permits', () => {
    const catalog = withPackForTest(packById('me'), () => renderStarterCatalog())
    const groups = catalog.split('\n## ')
    const body = (title: string) => groups.find((block) => block.startsWith(`${title}\n`)) ?? ''
    expect(body('Plumbing permits')).not.toBe('')
    for (const label of [
      'Internal plumbing permit',
      'Subsurface wastewater disposal permit',
      'Seasonal dwelling conversion permit',
    ]) {
      expect(body('Plumbing permits'), label).toContain(`### ${label}\n`)
      expect(body('Local permits and registrations'), label).not.toContain(`### ${label}\n`)
    }
  })

  it('has no plumbing group for a pack whose plumbing inspector owns nothing', () => {
    expect(renderStarterCatalog()).not.toContain('## Plumbing permits')
  })

  it('keeps the capitals inside a town setting label on the clocks page', () => {
    const clocks = withPackForTest(packById('me'), () => renderClocks())
    expect(clocks).toContain('(Chiban starting value)')
    expect(clocks).toContain('the DEP Chapter 1000 guideline ordinance')
    expect(clocks).toContain('a Board of Appeals hearing')
    expect(clocks).not.toContain('chiban starting value')
  })

  it('writes the active pack state pages under its docs folder and cites its own sources', () => {
    withPackForTest(XX_PACK, () => {
      const state = generatedPages().filter((page) => page.path.includes('/state-packs/'))
      expect(state.map((page) => path.basename(page.path)).sort()).toEqual(STATE_PAGE_NAMES)
      for (const page of state) {
        expect(page.path.startsWith('docs-site/docs/state-packs/xx/_generated/'), page.path).toBe(
          true,
        )
        const sources = page
          .render()
          .split('\n---\n')
          .slice(0, 1)
          .join('')
          .split('\n')
          .filter((line) => line.startsWith('  - '))
          .filter((line) => !line.includes('"src/'))
        expect(sources.length, page.path).toBeGreaterThan(0)
        for (const line of sources) expect(line.startsWith('  - "packs/xx/'), line).toBe(true)
      }
    })
  })
})
