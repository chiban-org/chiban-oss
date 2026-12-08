import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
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
const ENGINE_WORDS = new Set<string>([...STATE_CATEGORIES, 'draft'])
const EXPECTED_OVERLAP: readonly string[] = ['decided', 'intake', 'open']
const KEYS_SHARED_WITH_ENGINE_ENUMS = [
  'resolved',
  'ready',
  'scheduled',
  'passed',
  'failed',
  'cancelled',
] as const

interface SharedLine {
  file: string
  key: string
  line: string
}

const LINES_SHARING_A_STATE_KEY: readonly SharedLine[] = [
  {
    file: 'src/app/(staff)/staff/records/retention/page.tsx',
    key: 'scheduled',
    line: "if (state === 'scheduled') return 'No record has a later eligible date.'",
  },
  {
    file: 'src/components/parcels/picker/ParcelOptions.tsx',
    key: 'failed',
    line: "if (state.phase === 'failed')",
  },
  {
    file: 'src/components/staff/search/RecordSearchResults.tsx',
    key: 'failed',
    line: "if (state.phase === 'failed')",
  },
  {
    file: 'src/features/documents/whoCanSee.ts',
    key: 'failed',
    line: "if (state.switchOn) return { status: 'failed', label }",
  },
  {
    file: 'src/db/schema/health.ts',
    key: 'resolved',
    line: "state: text('state', { enum: ['firing', 'resolved'] }).notNull(),",
  },
  {
    file: 'src/features/health/alertState.ts',
    key: 'resolved',
    line: "state: 'firing' | 'resolved'",
  },
  {
    file: 'src/features/health/alertState.ts',
    key: 'resolved',
    line: ".set({ state: 'resolved', resolvedAt: now, lastSeenAt: now })",
  },
  { file: 'src/features/health/alertState.ts', key: 'resolved', line: "state: 'resolved'," },
  {
    file: 'src/features/health/channels/pagerChannel.ts',
    key: 'resolved',
    line: "event_action: msg.state === 'resolved' ? 'resolve' : 'trigger',",
  },
  {
    file: 'src/features/health/channels/types.ts',
    key: 'resolved',
    line: "state: 'firing' | 'resolved' | 'test'",
  },
  {
    file: 'src/features/health/runHealthCheck.ts',
    key: 'resolved',
    line: "summary: event.state === 'resolved' ? `${RESOLVED_PREFIX}${event.summary}` : event.summary,",
  },
  {
    file: 'src/features/boards/packetPanel.ts',
    key: 'cancelled',
    line: "state.kind === 'cancelled' ? null : await gatherPacket(db, actor, meetingId, signal)",
  },
  {
    file: 'src/features/boards/packetPanel.ts',
    key: 'cancelled',
    line: "const open = packet !== null && state.kind !== 'cancelled'",
  },
  {
    file: 'src/features/documents/whoCanSee.ts',
    key: 'passed',
    line: "if (state.shown) return { status: 'passed', label: 'Shown on the public site' }",
  },
  {
    file: 'src/features/payments/webhookAddress.ts',
    key: 'ready',
    line: "| { state: 'ready'; address: string; receiving: boolean }",
  },
  { file: 'src/features/payments/webhookAddress.ts', key: 'ready', line: "state: 'ready'," },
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

function scannedLines(): { file: string; at: number; line: string }[] {
  return SCANNED_DIRS.flatMap((dir) => sourceFiles(dir))
    .filter(scanned)
    .flatMap((file) =>
      readFileSync(path.join(ROOT, file), 'utf8')
        .split('\n')
        .map((line, i) => ({ file, at: i + 1, line: line.trim() })),
    )
}

function sharedKeysOf(file: string, line: string): string[] {
  return LINES_SHARING_A_STATE_KEY.filter((s) => s.file === file && s.line === line).map(
    (s) => s.key,
  )
}

function couplingHits(keys: readonly string[]): string[] {
  const full = accessOf(keys)
  return scannedLines().flatMap(({ file, at, line }) => {
    const shared = sharedKeysOf(file, line)
    const pattern =
      shared.length === 0 ? full : accessOf(keys.filter((key) => !shared.includes(key)))
    return pattern.test(line) ? [`${file}:${at}: ${line}`] : []
  })
}

function sharedLinesFound(): SharedLine[] {
  const patterns = KEYS_SHARED_WITH_ENGINE_ENUMS.map((key) => ({ key, pattern: accessOf([key]) }))
  return scannedLines().flatMap(({ file, line }) =>
    patterns.filter(({ pattern }) => pattern.test(line)).map(({ key }) => ({ file, key, line })),
  )
}

function bySharedLine(a: SharedLine, b: SharedLine): number {
  return `${a.file}|${a.key}|${a.line}`.localeCompare(`${b.file}|${b.key}|${b.line}`)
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
    expect(couplingHits([...lifecycleKeys(), ...stateKeys()])).toEqual([])
  })

  it('allows exactly the engine lines that share a phase 5 state key with another enum', () =>
    expect([...sharedLinesFound()].sort(bySharedLine)).toEqual(
      [...LINES_SHARING_A_STATE_KEY].sort(bySharedLine),
    ))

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
