import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ME_PACK } from '@packs/me'
import { ME_CLASSIFICATIONS } from '@packs/me/classifications'
import { asc, inArray, sql } from 'drizzle-orm'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { configVersions } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { buildingGateDefinitions } from '@/features/building/gates'
import { evaluateGates } from '@/features/gates/evaluateGates'
import { registerGate } from '@/features/gates/registry'
import { setActivePackForTest } from '@/features/packs/registry'
import { appTypeBody } from '@/test/configFixtures'
import { makeEmptyDb, type TestDb } from '@/test/db'
import {
  type ConfigSeed,
  insertConfigVersion,
  SEED_ACTOR,
  seedApplicationType,
  seedFiledApplication,
} from '@/test/migrationSeeds'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const opened: TestDb[] = []
const TODAY = '2027-03-02' as CivilDate
const LOCAL_OPTIONS_TAG = /^\d+_local_options$/

const V1_PUBLISHED_AT = new Date('2027-03-02T14:00:00Z')
const V2_PUBLISHED_AT = new Date('2027-03-02T16:00:00Z')
const V1_PROGRAM = {
  key: 'default',
  permitsEnabled: true,
  codeChoice: 'state_code',
  residents: null,
}
const V2_PROGRAM = { key: 'default', permitsEnabled: false, codeChoice: null, residents: 5200 }
const V3_PROGRAM = {
  key: 'default',
  permitsEnabled: true,
  codeChoice: 'me.code.mubec',
  residents: 5200,
}
const SUBMITTED_WHILE_ON = new Date('2027-03-02T15:00:00Z')
const SUBMITTED_WHILE_OFF = new Date('2027-03-02T17:00:00Z')
const FILED_WITH_STATE_CODE = { codeChoice: 'state_code' }
const FILED_WITH_NO_CODE = { codeChoice: null }
const FILED_WITH_MUBEC = { codeChoice: 'me.code.mubec' }
const NH_CODE_GATE = 'nh.bp.code_edition_recorded'
const ME_CODE_GATE = 'me.bp.code_edition_recorded'
const NH_TYPE = appTypeBody()
const ME_TYPE = appTypeBody({
  key: 'MEBP',
  prefix: 'MB',
  classification: 'me.building_permit',
  bindings: ME_CLASSIFICATIONS.find((c) => c.key === 'me.building_permit')?.mandatoryRuleKeys ?? [],
  workflow: { allowsDirectIssue: true, substeps: [], closesOn: 'certificate_of_occupancy' },
})
const PROGRAM_V1: ConfigSeed = {
  kind: 'building_program',
  key: 'default',
  version: 1,
  status: 'superseded',
  publishedAt: V1_PUBLISHED_AT,
  body: V1_PROGRAM,
}
const PROGRAM_V2: ConfigSeed = {
  ...PROGRAM_V1,
  version: 2,
  status: 'published',
  publishedAt: V2_PUBLISHED_AT,
  body: V2_PROGRAM,
}
const PROGRAM_V3: ConfigSeed = {
  ...PROGRAM_V1,
  version: 3,
  status: 'draft',
  publishedAt: null,
  body: V3_PROGRAM,
}

afterEach(() => {
  setActivePackForTest(null)
})
afterAll(async () => {
  await Promise.all(opened.map((h) => h.drop()))
})

async function migrationsBeforeLocalOptions(): Promise<string> {
  const target = await mkdtemp(path.join(tmpdir(), 'migrations-'))
  await cp(path.resolve(process.cwd(), 'drizzle'), target, { recursive: true })
  const journalPath = path.join(target, 'meta', '_journal.json')
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[]
  }
  const localOptions = journal.entries.find((e) => LOCAL_OPTIONS_TAG.test(e.tag))
  if (localOptions === undefined) throw new Error('no local_options migration in the journal')
  journal.entries = journal.entries.filter((e) => e.idx < localOptions.idx)
  await writeFile(journalPath, JSON.stringify(journal))
  return target
}

async function dbBeforeLocalOptions(): Promise<TestDb> {
  const handle = await makeEmptyDb()
  opened.push(handle)
  const old = await applyMigrations(handle.db, signal, await migrationsBeforeLocalOptions())
  expect(old).toEqual({ ok: true, value: { applied: true } })
  return handle
}

async function migrate(handle: TestDb): Promise<void> {
  expect(await applyMigrations(handle.db, signal)).toEqual({ ok: true, value: { applied: true } })
}

async function rows<T>(handle: TestDb, text: ReturnType<typeof sql>): Promise<T[]> {
  return (await handle.db.execute(text)).rows as T[]
}

async function filedUnder(
  handle: TestDb,
  type: typeof NH_TYPE,
  snapshots: readonly unknown[],
): Promise<string[]> {
  const pins = await seedApplicationType(handle, type)
  const ids: string[] = []
  for (const [index, snapshot] of snapshots.entries()) {
    const number = `${type.prefix}-2027-${String(index + 1).padStart(4, '0')}`
    ids.push(await seedFiledApplication(handle, { pins, typeKey: type.key, number, snapshot }))
  }
  return ids
}

async function submittedAt(handle: TestDb, applicationId: string, at: Date): Promise<void> {
  await handle.db.execute(
    sql`insert into application_snapshots
        (application_id, sequence, reason, body, body_sha256, created_by, created_at)
      values (${applicationId}, 1, 'submission', '{}'::jsonb, 'seed', ${SEED_ACTOR}, ${at.toISOString()})`,
  )
}

async function permitsAfterMigration(handle: TestDb, applicationId: string): Promise<unknown> {
  const [row] = await rows<{ permits: unknown }>(
    handle,
    sql`select applicability->'building_permits' as permits from applications where id = ${applicationId}`,
  )
  return row?.permits
}

async function codeGateAfterMigration(handle: TestDb, applicationId: string, gateKey: string) {
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  if (app === null) throw new Error('missing application')
  const results = await handle.db.transaction((tx) =>
    evaluateGates(tx, app, 'issued', TODAY, signal),
  )
  return results.find((g) => g.key === gateKey)
}

describe('local options migration', () => {
  it('moves every building program version to local options, keeping history', async () => {
    const handle = await dbBeforeLocalOptions()
    for (const program of [PROGRAM_V1, PROGRAM_V2, PROGRAM_V3]) {
      await insertConfigVersion(handle, program)
    }
    await migrate(handle)
    const versions = await handle.db
      .select({
        kind: configVersions.kind,
        version: configVersions.version,
        status: configVersions.status,
        publishedAt: configVersions.publishedAt,
        body: configVersions.body,
      })
      .from(configVersions)
      .where(inArray(configVersions.kind, ['building_program', 'local_options']))
      .orderBy(asc(configVersions.version))
    expect(versions).toEqual([
      {
        kind: 'local_options',
        version: 1,
        status: 'superseded',
        publishedAt: V1_PUBLISHED_AT,
        body: {
          key: 'default',
          values: { building_permits: true, building_code_choice: 'state_code' },
          facts: {},
        },
      },
      {
        kind: 'local_options',
        version: 2,
        status: 'published',
        publishedAt: V2_PUBLISHED_AT,
        body: {
          key: 'default',
          values: { building_permits: false, building_code_choice: null },
          facts: { residents: 5200 },
        },
      },
      {
        kind: 'local_options',
        version: 3,
        status: 'draft',
        publishedAt: null,
        body: {
          key: 'default',
          values: { building_permits: true, building_code_choice: 'me.code.mubec' },
          facts: { residents: 5200 },
        },
      },
    ])
    const left = await rows<{ count: number }>(
      handle,
      sql`select count(*)::int as count from config_versions where kind = 'building_program'`,
    )
    expect(left).toEqual([{ count: 0 }])
  })

  it('rewrites submitted snapshots and leaves null ones null', async () => {
    const handle = await dbBeforeLocalOptions()
    const ids = await filedUnder(handle, NH_TYPE, [FILED_WITH_STATE_CODE, FILED_WITH_NO_CODE, null])
    await migrate(handle)
    const snapshots = []
    for (const id of ids) {
      const [row] = await rows<{ applicability: unknown }>(
        handle,
        sql`select applicability from applications where id = ${id}`,
      )
      snapshots.push(row?.applicability)
    }
    expect(snapshots).toEqual([
      { building_permits: true, building_code_choice: 'state_code' },
      { building_permits: true, building_code_choice: null },
      null,
    ])
  })

  it('records building permits off for an application submitted while the town had them off', async () => {
    const handle = await dbBeforeLocalOptions()
    for (const program of [PROGRAM_V1, PROGRAM_V2]) await insertConfigVersion(handle, program)
    const [id = ''] = await filedUnder(handle, NH_TYPE, [FILED_WITH_STATE_CODE])
    await submittedAt(handle, id, SUBMITTED_WHILE_OFF)
    await migrate(handle)
    expect(await permitsAfterMigration(handle, id)).toBe(false)
  })

  it('records building permits on for an application submitted while the town had them on', async () => {
    const handle = await dbBeforeLocalOptions()
    for (const program of [PROGRAM_V1, PROGRAM_V2]) await insertConfigVersion(handle, program)
    const [id = ''] = await filedUnder(handle, NH_TYPE, [FILED_WITH_STATE_CODE])
    await submittedAt(handle, id, SUBMITTED_WHILE_ON)
    await migrate(handle)
    expect(await permitsAfterMigration(handle, id)).toBe(true)
  })

  it('records building permits on when no building program was published before submission', async () => {
    const handle = await dbBeforeLocalOptions()
    const [noConfig = '', beforeFirst = ''] = await filedUnder(handle, NH_TYPE, [
      FILED_WITH_STATE_CODE,
      FILED_WITH_STATE_CODE,
    ])
    await submittedAt(handle, noConfig, SUBMITTED_WHILE_ON)
    await migrate(handle)
    expect(await permitsAfterMigration(handle, noConfig)).toBe(true)
    expect(await permitsAfterMigration(handle, beforeFirst)).toBe(true)
  })

  it('keeps the code edition gate blocking an NH application filed under the state code', async () => {
    const handle = await dbBeforeLocalOptions()
    const [applicationId = ''] = await filedUnder(handle, NH_TYPE, [FILED_WITH_STATE_CODE])
    await migrate(handle)
    const gate = await codeGateAfterMigration(handle, applicationId, NH_CODE_GATE)
    expect(gate?.effective).toBe('blocked')
  })

  it('drops the code edition gate from an NH application filed with no code', async () => {
    const handle = await dbBeforeLocalOptions()
    const [applicationId = ''] = await filedUnder(handle, NH_TYPE, [FILED_WITH_NO_CODE])
    await migrate(handle)
    expect(await codeGateAfterMigration(handle, applicationId, NH_CODE_GATE)).toBeUndefined()
  })

  it('still blocks a Maine application filed under MUBEC on the code edition', async () => {
    const handle = await dbBeforeLocalOptions()
    const [applicationId = ''] = await filedUnder(handle, ME_TYPE, [FILED_WITH_MUBEC])
    await migrate(handle)
    setActivePackForTest(ME_PACK)
    for (const gate of buildingGateDefinitions()) registerGate(gate)
    const gate = await codeGateAfterMigration(handle, applicationId, ME_CODE_GATE)
    expect(gate?.effective).toBe('blocked')
  })
})
