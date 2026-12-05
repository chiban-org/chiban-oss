import { readdirSync, readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const MIGRATIONS = new URL('../../../drizzle/', import.meta.url)
const CLOCK_OWNER_FILE = readdirSync(MIGRATIONS).find((f) => f.endsWith('_clock_owner.sql'))
const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld
let applicationId: string
let otherId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  applicationId = (await makeApplication(handle.db, world)).applicationId
  otherId = (await makeApplication(handle.db, world)).applicationId
})
afterEach(async () => {
  await handle.drop()
})

async function runMigrationBody(): Promise<void> {
  expect(CLOCK_OWNER_FILE).toBeDefined()
  const statements = readFileSync(new URL(CLOCK_OWNER_FILE ?? '', MIGRATIONS), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
  const first = statements.findIndex((s) => s.includes('ADD COLUMN "case_kind"'))
  for (const statement of statements.slice(first)) await handle.db.execute(sql.raw(statement))
}

describe('clock owner', () => {
  it('backfills the owner of a clock made before the columns existed', async () => {
    await handle.db.execute(
      sql.raw('ALTER TABLE clocks DROP CONSTRAINT clocks_application_owner_check'),
    )
    await handle.db.execute(
      sql.raw(
        'ALTER TABLE clocks DROP COLUMN case_kind, DROP COLUMN case_id, DROP COLUMN started_by_event_seq',
      ),
    )
    await handle.db.execute(
      sql.raw(
        `INSERT INTO clocks (application_id, rule_key, rule_version, pack_version, start_event, start_date, length_value, length_unit, counting_method, computed_due, current_due, source) VALUES ('${applicationId}', 'nh.bp.decision', 1, '0.13.0', 'application_completed', '2027-03-02', 21, 'days', 'calendar days', '2027-03-23', '2027-03-23', 'pack_rule')`,
      ),
    )
    await runMigrationBody()
    const [row] = await handle.db.select().from(clocks)
    expect(row).toMatchObject({
      caseKind: 'application',
      caseId: applicationId,
      startedByEventSeq: null,
    })
  })

  it('writes the owner on every new clock', async () => {
    await handle.db.transaction((tx) =>
      startClocksFor(tx, applicationId, 'application_completed', d('2027-03-02'), signal),
    )
    const rows = await clocksForCase(handle.db, { kind: 'application', id: applicationId })
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row).toMatchObject({ caseKind: 'application', caseId: applicationId, applicationId })
    }
  })

  it('refuses an application clock with no application id', async () => {
    await handle.db.transaction((tx) =>
      startClocksFor(tx, applicationId, 'application_completed', d('2027-03-02'), signal),
    )
    await expectDbError(
      handle.db.update(clocks).set({ applicationId: null }).where(eq(clocks.caseId, applicationId)),
      /clocks_application_owner_check/,
    )
  })

  it('refuses an application clock owned by another case', async () => {
    await handle.db.transaction((tx) =>
      startClocksFor(tx, applicationId, 'application_completed', d('2027-03-02'), signal),
    )
    await expectDbError(
      handle.db
        .update(clocks)
        .set({ caseId: otherId })
        .where(eq(clocks.applicationId, applicationId)),
      /clocks_application_owner_check/,
    )
  })

  it('throws on a clock with no application', () => {
    expect(() => clockApplicationId({ id: 'c1', applicationId: null })).toThrow(
      'A clock has no application',
    )
  })
})
