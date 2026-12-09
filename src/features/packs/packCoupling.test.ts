import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../../..')
const SCANNED_DIRS = ['src', 'scripts']

const ALLOWED_FILES = new Set([
  'src/features/packs/registry.ts',
  'src/features/packs/registryAbutters.ts',
])
const ALLOWED_PREFIXES = ['src/test/', 'src/features/demo/', 'src/features/packs/probes/']
const TEST_FILE = /\.test\.tsx?$/
const SOURCE_FILE = /\.tsx?$/
const SOURCE_OR_YAML_FILE = /\.(?:tsx?|yaml)$/
const NH_IMPORT = /['"]@packs\/nh[/'"]/
const NH_KEY_LITERAL = /['"`]nh\./
const ME_IMPORT = /['"]@packs\/me[/'"]/
const ME_KEY_LITERAL = /['"`]me\./
const KY_IMPORT = /['"]@packs\/ky[/'"]/
const KY_KEY_LITERAL = /['"`]ky\./
const DELETED_BUILDING_PROGRAM =
  /building_program|buildingProgram|BuildingProgram|codeChoice|permitsEnabled|buildingCodes|['"`]building_permits['"`]|['"`]building_code_choice['"`]/
const DELETED_COUNTING_NAMES =
  /\b(countingCitations|CountingCitations|packCountingCitations|rollsToNextBusinessDay)\b/
const PACK_CALENDAR_CALL = /\bpack(Holiday|Town)Calendar\(/
const CONDITION_NAME = /\b(regional_impact_yes|des_within_500ft|source_water_area)\b/
const AGENCY_ROLE = /\bnh_des\b/
const NH_BOARD_KEYS =
  'planning_board|zba|historic_district_commission|building_code_board_of_appeals|conservation_commission|heritage_commission|agricultural_commission|housing_commission'
const BOARD_KEY_LITERAL = new RegExp(`['"\`](${NH_BOARD_KEYS})['"\`]`)
const BOARD_KEY_PROPERTY = new RegExp(`(^|[\\s{,])(${NH_BOARD_KEYS})\\s*:`)
const BOARD_DERIVED_NAME = /\b(zba_decision|pb_decision|zba_appeal|municipal_officers)\b/
const DELETED_BOARD_KIND_NAME =
  /\b(BOARD_KINDS|BOARD_KIND_BEHAVIOUR|boardKinds|recordDesDetermination|recordSourceWaterDetermination)\b/
const ROLE_NAME_BAN =
  /\b(planningBoardDecision|zbaDecision|planningBoardCompleteness|zbaHearing|adminAppealToZba|zbaExercise|desProximity)\b/
const THIS_FILE = 'src/features/packs/packCoupling.test.ts'
const DELETED_MECHANISM =
  /'deemed_refused'|'selectmen_certification'|deemed_refusals|\bdeemedRefusals?\b|refuseBySilence|offersCertification|certificationClock/

function sourceFiles(dir: string, wanted: RegExp = SOURCE_FILE, acc: string[] = []): string[] {
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) sourceFiles(rel, wanted, acc)
    else if (wanted.test(entry.name)) acc.push(rel)
  }
  return acc
}

function scanned(rel: string, extraAllowed: readonly string[] = []): boolean {
  if (extraAllowed.includes(rel)) return false
  if (ALLOWED_FILES.has(rel) || TEST_FILE.test(rel)) return false
  return !ALLOWED_PREFIXES.some((prefix) => rel.startsWith(prefix))
}

function couplingHits(
  matches: (line: string) => boolean,
  extraAllowed: readonly string[] = [],
): string[] {
  return SCANNED_DIRS.flatMap((dir) => sourceFiles(dir))
    .filter((rel) => scanned(rel, extraAllowed))
    .flatMap((rel) => {
      const text = readFileSync(path.join(ROOT, rel), 'utf8')
      return text
        .split('\n')
        .flatMap((line, i) => (matches(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []))
    })
}

describe('engine coupling to the New Hampshire pack', () => {
  it('no engine file imports @packs/nh or names an nh. key', () => {
    expect(couplingHits((line) => NH_IMPORT.test(line) || NH_KEY_LITERAL.test(line))).toEqual([])
  })

  it('no engine file imports @packs/me or names an me. key', () => {
    expect(couplingHits((line) => ME_IMPORT.test(line) || ME_KEY_LITERAL.test(line))).toEqual([])
  })

  it('no engine file imports @packs/ky or names a ky. key', () => {
    expect(couplingHits((line) => KY_IMPORT.test(line) || KY_KEY_LITERAL.test(line))).toEqual([])
  })

  it('no engine file names the deleted building program', () => {
    expect(couplingHits((line) => DELETED_BUILDING_PROGRAM.test(line))).toEqual([])
  })

  it('engine files count with the town calendar, not the pack-only one', () => {
    expect(
      couplingHits((line) => PACK_CALENDAR_CALL.test(line), ['src/features/packs/holidays.ts']),
    ).toEqual([])
  })

  it('no engine file names a deleted operation-of-law mechanism', () => {
    expect(couplingHits((line) => DELETED_MECHANISM.test(line))).toEqual([])
  })

  it('detects the deleted names and lets the kept stored names through', () => {
    expect(DELETED_MECHANISM.test("kind: 'deemed_refused'")).toBe(true)
    expect(DELETED_MECHANISM.test("kind: 'selectmen_certification'")).toBe(true)
    expect(DELETED_MECHANISM.test('.from(deemedRefusals)')).toBe(true)
    expect(DELETED_MECHANISM.test("pgTable('deemed_refusals'")).toBe(true)
    expect(
      DELETED_MECHANISM.test("import { x } from '@/features/applications/deemedRefusal'"),
    ).toBe(true)
    expect(DELETED_MECHANISM.test('deemedRefusal: true')).toBe(true)
    expect(DELETED_MECHANISM.test('.from(selectmenCertifications)')).toBe(false)
    expect(DELETED_MECHANISM.test("pgTable('selectmen_certifications'")).toBe(false)
    expect(DELETED_MECHANISM.test("action: 'application.deemed_refusal'")).toBe(false)
  })

  it('detects an import and a key literal', () => {
    expect(NH_IMPORT.test(`import { X } from '@packs/nh/manifest'`)).toBe(true)
    expect(NH_IMPORT.test(`import '@packs/nh'`)).toBe(true)
    expect(NH_KEY_LITERAL.test("const k = 'nh.bp.decision'")).toBe(true)
    expect(NH_KEY_LITERAL.test('const k = `nh.${suffix}`')).toBe(true)
    expect(NH_KEY_LITERAL.test("const k = 'xx.bp.decision'")).toBe(false)
  })

  it('detects a Maine import and key literal', () => {
    expect(ME_IMPORT.test(`import { X } from '@packs/me'`)).toBe(true)
    expect(ME_KEY_LITERAL.test("ruleByKey(pack, 'me.bp.decision')")).toBe(true)
    expect(ME_KEY_LITERAL.test("const k = 'xx.bp.decision'")).toBe(false)
  })

  it('detects a Kentucky import and key literal', () => {
    expect(KY_IMPORT.test("import { X } from '@packs/ky'")).toBe(true)
    expect(KY_KEY_LITERAL.test("ruleByKey(pack, 'ky.records.response')")).toBe(true)
    expect(KY_KEY_LITERAL.test("'xx.bp.decision'")).toBe(false)
  })

  it('no file names a deleted counting citation or roll helper', () => {
    const hits = [
      ...SCANNED_DIRS.flatMap((dir) => sourceFiles(dir)),
      ...sourceFiles('packs', SOURCE_OR_YAML_FILE),
    ]
      .filter((rel) => rel !== THIS_FILE)
      .flatMap((rel) =>
        readFileSync(path.join(ROOT, rel), 'utf8')
          .split('\n')
          .flatMap((line, i) =>
            DELETED_COUNTING_NAMES.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : [],
          ),
      )
    expect(hits).toEqual([])
  })

  it('detects each deleted counting name', () => {
    for (const name of [
      'countingCitations',
      'CountingCitations',
      'packCountingCitations',
      'rollsToNextBusinessDay',
    ])
      expect(DELETED_COUNTING_NAMES.test(`use ${name}(x)`)).toBe(true)
    expect(DELETED_COUNTING_NAMES.test('countingPolicy')).toBe(false)
  })

  it('no engine file names a deleted condition', () => {
    expect(couplingHits((line) => CONDITION_NAME.test(line))).toEqual([])
  })

  it('detects each deleted condition name and not a pack determination key', () => {
    for (const name of ['regional_impact_yes', 'des_within_500ft', 'source_water_area'])
      expect(CONDITION_NAME.test(`when: '${name}'`)).toBe(true)
    expect(CONDITION_NAME.test("when: 'xx.wetland_buffer'")).toBe(false)
    expect(CONDITION_NAME.test('planning_board_chair')).toBe(false)
  })

  it('no engine file names the NH agency role', () => {
    expect(couplingHits((line) => AGENCY_ROLE.test(line))).toEqual([])
  })

  it('detects the NH agency role and lets the signer roles through', () => {
    expect(AGENCY_ROLE.test("roles: ['nh_des']")).toBe(true)
    expect(AGENCY_ROLE.test("z.literal('nh_des')")).toBe(true)
    expect(AGENCY_ROLE.test('water_office')).toBe(false)
    expect(AGENCY_ROLE.test('planning_board_chair')).toBe(false)
    expect(AGENCY_ROLE.test('zba_chair')).toBe(false)
  })

  it('no engine file names an NH board key or a board-derived name', () => {
    expect(
      couplingHits(
        (line) =>
          BOARD_KEY_LITERAL.test(line) ||
          BOARD_KEY_PROPERTY.test(line) ||
          BOARD_DERIVED_NAME.test(line) ||
          DELETED_BOARD_KIND_NAME.test(line),
      ),
    ).toEqual([])
  })

  it('detects board keys and board-derived names', () => {
    expect(BOARD_KEY_LITERAL.test("boardKind === 'zba'")).toBe(true)
    expect(BOARD_KEY_PROPERTY.test('  planning_board: {')).toBe(true)
    expect(BOARD_KEY_LITERAL.test("'planning_board_chair'")).toBe(false)
    expect(BOARD_KEY_PROPERTY.test('  zba_chair: {')).toBe(false)
    expect(BOARD_DERIVED_NAME.test("kind: 'pb_decision'")).toBe(true)
    expect(BOARD_DERIVED_NAME.test('zbaDecision')).toBe(false)
  })

  it('detects the deleted board kind names', () => {
    for (const name of [
      'BOARD_KINDS',
      'BOARD_KIND_BEHAVIOUR',
      'boardKinds',
      'recordDesDetermination',
      'recordSourceWaterDetermination',
    ])
      expect(DELETED_BOARD_KIND_NAME.test(`use ${name}(x)`)).toBe(true)
    expect(DELETED_BOARD_KIND_NAME.test('boardKindsFor')).toBe(false)
  })

  it('no engine file names a board-shaped rule role', () => {
    expect(couplingHits((line) => ROLE_NAME_BAN.test(line))).toEqual([])
  })

  it('detects the board-shaped rule roles and lets the function names and signer roles through', () => {
    for (const name of [
      'planningBoardDecision',
      'zbaDecision',
      'planningBoardCompleteness',
      'zbaHearing',
      'adminAppealToZba',
      'zbaExercise',
      'desProximity',
    ])
      expect(ROLE_NAME_BAN.test(`roles.${name}`)).toBe(true)
    for (const name of ['planningDecision', 'appealsHearing', 'proximityNotice', 'zba_chair'])
      expect(ROLE_NAME_BAN.test(`roles.${name}`)).toBe(false)
  })
})
