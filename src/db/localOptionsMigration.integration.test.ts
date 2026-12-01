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
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeEmptyDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const opened: TestDb[] = []
const ACTOR = '00000000-0000-4000-8000-000000000001'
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
const FILED_WITH_STATE_CODE = { codeChoice: 'state_code' }
const FILED_WITH_NO_CODE = { codeChoice: null }
const FILED_WITH_MUBEC = { codeChoice: 'me.code.mubec' }
const NH_CODE_GATE = 'nh.bp.code_edition_recorded'
const ME_CODE_GATE = 'me.bp.code_edition_recorded'
const ME_TYPE_KEY = 'MEBP'
const ME_BUILDING_BINDINGS =
  ME_CLASSIFICATIONS.find((c) => c.key === 'me.building_permit')?.mandatoryRuleKeys ?? []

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

interface ProgramVersion {
  version: number
  status: string
  publishedAt: Date | null
  body: unknown
}

async function insertProgram(handle: TestDb, program: ProgramVersion): Promise<void> {
  const { version, status, publishedAt, body } = program
  await handle.db.execute(
    sql`insert into config_versions (kind, key, version, status, body, created_by, published_at)
      values ('building_program', 'default', ${version}, ${status}, ${JSON.stringify(body)}::jsonb,
        ${ACTOR}, ${publishedAt === null ? null : publishedAt.toISOString()})`,
  )
}

async function fileWithStoredSnapshot(
  handle: TestDb,
  applicationId: string,
  snapshot: unknown,
): Promise<void> {
  await handle.db.execute(
    sql`update applications set state = 'under_review',
      applicability = ${snapshot === null ? null : JSON.stringify(snapshot)}::jsonb
      where id = ${applicationId}`,
  )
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
    await insertProgram(handle, {
      version: 1,
      status: 'superseded',
      publishedAt: V1_PUBLISHED_AT,
      body: V1_PROGRAM,
    })
    await insertProgram(handle, {
      version: 2,
      status: 'published',
      publishedAt: V2_PUBLISHED_AT,
      body: V2_PROGRAM,
    })
    await insertProgram(handle, {
      version: 3,
      status: 'draft',
      publishedAt: null,
      body: V3_PROGRAM,
    })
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
    const world = await setupPermitWorld(handle.db)
    const filed = [FILED_WITH_STATE_CODE, FILED_WITH_NO_CODE, null]
    const ids: string[] = []
    for (const snapshot of filed) {
      const app = await makeApplication(handle.db, world)
      await fileWithStoredSnapshot(handle, app.applicationId, snapshot)
      ids.push(app.applicationId)
    }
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

  it('drops the code edition gate from an NH application filed with no code', async () => {
    const handle = await dbBeforeLocalOptions()
    const world = await setupPermitWorld(handle.db)
    const app = await makeApplication(handle.db, world)
    await fileWithStoredSnapshot(handle, app.applicationId, FILED_WITH_NO_CODE)
    await migrate(handle)
    expect(await codeGateAfterMigration(handle, app.applicationId, NH_CODE_GATE)).toBeUndefined()
  })

  it('still blocks a Maine application filed under MUBEC on the code edition', async () => {
    const handle = await dbBeforeLocalOptions()
    const world = await setupPermitWorld(handle.db)
    setActivePackForTest(ME_PACK)
    for (const gate of buildingGateDefinitions()) registerGate(gate)
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      ME_TYPE_KEY,
      appTypeBody({
        key: ME_TYPE_KEY,
        prefix: 'MB',
        classification: 'me.building_permit',
        bindings: ME_BUILDING_BINDINGS,
        workflow: { allowsDirectIssue: true, substeps: [], closesOn: 'certificate_of_occupancy' },
      }),
    )
    const app = await makeApplication(handle.db, world, {}, undefined, ME_TYPE_KEY)
    await fileWithStoredSnapshot(handle, app.applicationId, FILED_WITH_MUBEC)
    await migrate(handle)
    const gate = await codeGateAfterMigration(handle, app.applicationId, ME_CODE_GATE)
    expect(gate?.effective).toBe('blocked')
  })
})
