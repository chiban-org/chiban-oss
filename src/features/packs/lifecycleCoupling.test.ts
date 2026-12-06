import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { CORE_STATES } from '@/features/applications/states'
import { packById } from '@/features/packs/registry'
import { STATE_CATEGORIES } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'

const ROOT = path.resolve(__dirname, '../../..')
const SCANNED_DIRS = ['src', 'scripts']
const ALLOWED_FILES = new Set([
  'src/features/packs/registry.ts',
  'src/features/packs/registryAbutters.ts',
])
const ALLOWED_PREFIXES = ['src/test/', 'src/features/demo/', 'src/features/packs/probes/']
const TEST_FILE = /\.test\.tsx?$/
const SOURCE_FILE = /\.tsx?$/

const LIFECYCLE_PACKS = [packById('nh'), packById('me'), packById('ky'), XX_LIFECYCLE]
const ENGINE_WORDS = new Set<string>([...CORE_STATES, ...STATE_CATEGORIES, 'draft'])
const EXPECTED_OVERLAP: readonly string[] = [
  'closed',
  'decided',
  'denied',
  'expired',
  'issued',
  'submitted',
  'suspended',
  'under_review',
  'withdrawn',
]
const STATE_IDENTIFIERS =
  'states?|fromState|toState|from_state|to_state|initial|lifecycleKey|lifecycle_key'

function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) sourceFiles(rel, acc)
    else if (SOURCE_FILE.test(entry.name)) acc.push(rel)
  }
  return acc
}

function scanned(rel: string): boolean {
  if (ALLOWED_FILES.has(rel) || TEST_FILE.test(rel)) return false
  return !ALLOWED_PREFIXES.some((prefix) => rel.startsWith(prefix))
}

function couplingHits(matches: (line: string) => boolean): string[] {
  return SCANNED_DIRS.flatMap((dir) => sourceFiles(dir))
    .filter(scanned)
    .flatMap((rel) => {
      const text = readFileSync(path.join(ROOT, rel), 'utf8')
      return text
        .split('\n')
        .flatMap((line, i) => (matches(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []))
    })
}

function lifecycleKeys(): string[] {
  return LIFECYCLE_PACKS.flatMap((p) => (p.manifest.lifecycles ?? []).map((l) => l.key))
}

function allStateKeys(): string[] {
  const keys = LIFECYCLE_PACKS.flatMap((p) =>
    (p.manifest.lifecycles ?? []).flatMap((l) => l.states.map((s) => s.key)),
  )
  return [...new Set(keys)]
}

function stateKeys(): string[] {
  return allStateKeys().filter((key) => !ENGINE_WORDS.has(key))
}

function skippedStateKeys(): string[] {
  return allStateKeys()
    .filter((key) => ENGINE_WORDS.has(key))
    .sort()
}

function accessOf(keys: readonly string[]): RegExp {
  if (keys.length === 0) return /(?!)/
  const alternatives = keys.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const quoted = `['"\`](?:${alternatives})['"\`]`
  const identifier = `\\b(?:${STATE_IDENTIFIERS})\\b`
  return new RegExp(`${identifier}.{0,40}${quoted}|${quoted}.{0,40}${identifier}`)
}

describe('engine coupling to pack state and lifecycle keys', () => {
  it('no engine file reads or writes a pack state or lifecycle key', () => {
    const pattern = accessOf([...lifecycleKeys(), ...stateKeys()])
    expect(couplingHits((line) => pattern.test(line))).toEqual([])
  })

  it('collects the xx lifecycle and its state keys', () => {
    expect(lifecycleKeys()).toContain('xx.review_process')
    expect(stateKeys()).toEqual(
      expect.arrayContaining([
        'lodged',
        'before_land_board',
        'land_board_granted',
        'turned_down',
        'granted_by_silence',
        'abandoned',
      ]),
    )
  })

  it('skips exactly the expected engine-word overlap', () => {
    expect(skippedStateKeys()).toEqual(EXPECTED_OVERLAP)
  })

  it('detects a hard-coded state or lifecycle comparison and nothing else', () => {
    const pattern = accessOf(['xx.review_process', 'lodged'])
    expect(pattern.test("if (app.state === 'lodged') return")).toBe(true)
    expect(pattern.test("where(eq(applications.state, 'lodged'))")).toBe(true)
    expect(pattern.test("lifecycleKey === 'xx.review_process'")).toBe(true)
    expect(pattern.test('const next = { toState: `lodged` }')).toBe(true)
    expect(pattern.test("sort: 'lodged'")).toBe(false)
    expect(pattern.test("label: 'lodged'")).toBe(false)
    expect(pattern.test("if (app.state === 'lodged_late') return")).toBe(false)
    expect(accessOf([]).test("state === 'anything'")).toBe(false)
  })

  it('catches a planted comparison in an engine line', () => {
    const pattern = accessOf([...lifecycleKeys(), ...stateKeys()])
    expect(pattern.test("if (row.state === 'before_land_board') return")).toBe(true)
  })
})
