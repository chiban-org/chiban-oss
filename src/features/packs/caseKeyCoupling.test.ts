import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { XX_AREAS } from '@/test/packs/xx/areas'
import { XX_ORDERING_SLOTS } from '@/test/packs/xx/orderingSlots'
import { XX_PARTY_SLOTS } from '@/test/packs/xx/partySlots'
import { XX_VERMONT_SLOTS } from '@/test/packs/xx/slots'
import { XX_VESTING_PACK } from '@/test/packs/xx/vesting'

const ROOT = path.resolve(__dirname, '../../..')
const SCANNED_DIRS = ['src', 'scripts']
const ALLOWED_FILES = new Set([
  'src/features/packs/registry.ts',
  'src/features/packs/registryAbutters.ts',
])
const ALLOWED_PREFIXES = ['src/test/', 'src/features/demo/', 'src/features/packs/probes/']
const TEST_FILE = /\.test\.tsx?$/
const SOURCE_FILE = /\.tsx?$/

const PACKS: readonly StatePack[] = [
  packById('nh'),
  packById('me'),
  packById('ky'),
  XX_APPEAL_CASES,
  XX_AREAS,
  XX_ORDERING_SLOTS,
  XX_PARTY_SLOTS,
  XX_VERMONT_SLOTS,
  XX_VESTING_PACK,
]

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

function caseKeys(pack: StatePack): string[] {
  const m = pack.manifest
  return [
    ...pack.appealRoutes.map((r) => r.key),
    ...(m.holdKinds ?? []).map((k) => k.key),
    ...(m.linkKinds ?? []).map((k) => k.key),
    ...(m.authoritySlots ?? []).map((s) => s.key),
    ...(m.orderingSlots ?? []).map((s) => s.key),
    ...(m.areaKinds ?? []).map((a) => a.key),
    ...(m.vestingKinds ?? []).map((v) => v.key),
  ]
}

function allCaseKeys(): string[] {
  return [...new Set(PACKS.flatMap(caseKeys))]
}

const QUOTED = /(['"`])([^'"`]+)\1/g

function namesKey(keys: readonly string[]): (line: string) => boolean {
  const known = new Set(keys)
  return (line) => [...line.matchAll(QUOTED)].some((m) => known.has(m[2] ?? ''))
}

function hits(matches: (line: string) => boolean): string[] {
  return SCANNED_DIRS.flatMap((dir) => sourceFiles(dir))
    .filter(scanned)
    .flatMap((rel) =>
      readFileSync(path.join(ROOT, rel), 'utf8')
        .split('\n')
        .flatMap((line, i) => (matches(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : [])),
    )
}

describe('engine coupling to pack route, hold, link, slot, area and vesting keys', () => {
  it('collects a key of every kind it scans for', () =>
    expect(allCaseKeys()).toEqual(
      expect.arrayContaining([
        'nh.issuance_appeal',
        'nh.appeal_suspension',
        'nh.appeal_of',
        'me.development_hold',
        'ky.appeal_of',
        'xx.etj',
        'xx.appeal_hold',
      ]),
    ))

  it('collects every authority slot, ordering slot and vesting kind of the fixtures', () => {
    const keys = allCaseKeys()
    const declared = PACKS.flatMap((p) => [
      ...(p.manifest.authoritySlots ?? []).map((s) => s.key),
      ...(p.manifest.orderingSlots ?? []).map((s) => s.key),
      ...(p.manifest.vestingKinds ?? []).map((v) => v.key),
    ])
    expect(declared.length).toBeGreaterThan(0)
    expect(keys).toEqual(expect.arrayContaining(declared))
  })

  it('no engine file names one of those keys', () =>
    expect(hits(namesKey(allCaseKeys()))).toEqual([]))

  it('catches a planted key in an engine line', () => {
    const names = namesKey(allCaseKeys())
    expect(names("if (hold.holdKind === 'nh.appeal_suspension') return")).toBe(true)
    expect(names("const area = 'xx.etj'")).toBe(true)
    expect(names("const other = 'xx.etj_wide'")).toBe(false)
  })
})
