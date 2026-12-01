import { readdirSync, readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, operationOfLawOutcomes, selectmenCertifications } from '@/db/schema'
import { recordFiredOutcome, shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { recordAdjustment } from '@/features/clocks/adjustClock'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import { addDays, type CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const MIGRATIONS = new URL('../../../drizzle/', import.meta.url)
const BACKFILL_FILE = readdirSync(MIGRATIONS).find((f) =>
  f.endsWith('_operation_of_law_backfill.sql'),
)
const DEEMED_REFUSALS_TABLE = `CREATE TABLE "deemed_refusals" (
	"application_id" uuid PRIMARY KEY NOT NULL,
	"rule_key" text NOT NULL,
	"rule_version" integer NOT NULL,
	"due_on" date NOT NULL,
	"fired_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
)`

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  await handle.db.execute(sql.raw('DROP TABLE IF EXISTS "deemed_refusals" CASCADE'))
  await handle.db.execute(sql.raw(DEEMED_REFUSALS_TABLE))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function backfill(): Promise<void> {
  expect(BACKFILL_FILE).toBeDefined()
  const statements = readFileSync(new URL(BACKFILL_FILE ?? '', MIGRATIONS), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter((s) => /^INSERT/.test(s))
  for (const statement of statements) await handle.db.execute(sql.raw(statement))
}

async function outcomes() {
  return await handle.db
    .select({
      applicationId: operationOfLawOutcomes.applicationId,
      ruleKey: operationOfLawOutcomes.ruleKey,
      ruleVersion: operationOfLawOutcomes.ruleVersion,
      trigger: operationOfLawOutcomes.trigger,
      result: operationOfLawOutcomes.result,
      dueOn: operationOfLawOutcomes.dueOn,
      firedOn: operationOfLawOutcomes.firedOn,
      createdAt: operationOfLawOutcomes.createdAt,
    })
    .from(operationOfLawOutcomes)
}

function decisionClock(
  applicationId: string,
  ruleKey: string,
  currentDue: string,
  status: 'running' | 'met',
): typeof clocks.$inferInsert {
  return {
    applicationId,
    ruleKey,
    ruleVersion: 1,
    packVersion: '0',
    startEvent: 'application_completed',
    startDate: '2027-04-14',
    lengthValue: 65,
    lengthUnit: 'days',
    countingMethod: 'calendar',
    computedDue: currentDue,
    currentDue,
    status,
    source: 'pack_rule',
  }
}

const nhDecisionClock = (applicationId: string, currentDue: string) =>
  decisionClock(applicationId, 'nh.pb.decision', currentDue, 'met')

function refusalRowSql(applicationId: string) {
  return sql`insert into deemed_refusals (application_id, rule_key, rule_version, due_on, fired_on, created_at)
    values (${applicationId}, 'me.bp.decision', 1, '2027-03-31', '2027-04-01', '2027-04-01T09:00:00Z')`
}

describe('operation of law backfill', () => {
  it('moves a deemed refusal row in as an automatic refusal and keeps its dates', async () => {
    const app = await makeApplication(handle.db, world, { state: 'denied' })
    await handle.db.execute(refusalRowSql(app.applicationId))
    await backfill()
    expect(await outcomes()).toEqual([
      {
        applicationId: app.applicationId,
        ruleKey: 'me.bp.decision',
        ruleVersion: 1,
        trigger: 'automatic',
        result: 'refused',
        dueOn: '2027-03-31',
        firedOn: '2027-04-01',
        createdAt: new Date('2027-04-01T09:00:00Z'),
      },
    ])
  })

  it('gives a certified selectmen row an on-request approval dated from its clock and decision', async () => {
    const app = await makeApplication(handle.db, world, { state: 'decided' })
    await handle.db.insert(clocks).values(nhDecisionClock(app.applicationId, '2027-06-18'))
    await handle.db.insert(selectmenCertifications).values({
      applicationId: app.applicationId,
      requestedOn: '2027-06-19',
      outcome: 'certified',
      decidedOn: '2027-06-25',
      recordedBy: world.staff.userId,
    })
    await backfill()
    expect(await outcomes()).toEqual([
      expect.objectContaining({
        ruleKey: 'nh.pb.decision',
        ruleVersion: 1,
        trigger: 'on_request',
        result: 'approved',
        dueOn: '2027-06-18',
        firedOn: '2027-06-25',
      }),
    ])
  })

  async function certifiedAfterExtension(requestedOn: string, days: number | null) {
    const app = await makeApplication(handle.db, world, { state: 'decided' })
    const [clock] = await handle.db
      .insert(clocks)
      .values(nhDecisionClock(app.applicationId, '2027-06-18'))
      .returning()
    if (clock === undefined) throw new Error('no clock')
    await handle.db.insert(selectmenCertifications).values({
      applicationId: app.applicationId,
      requestedOn,
      outcome: 'certified',
      decidedOn: '2027-06-25',
      recordedBy: world.staff.userId,
    })
    if (days !== null) {
      await handle.db.transaction((tx) =>
        recordAdjustment(
          tx,
          world.staff,
          clock,
          { kind: 'extension', days, newDue: addDays(d('2027-06-18'), days), reason: 'x' },
          signal,
        ),
      )
    }
  }

  it.each([
    ['unadjusted', '2027-06-19', null],
    ['after an extension past the request date', '2027-06-19', 5],
    ['after an extension short of the request date', '2027-06-25', 2],
  ])('records the due date the certified clock had, %s', async (_name, requestedOn, days) => {
    await certifiedAfterExtension(requestedOn, days)
    await backfill()
    expect(await outcomes()).toEqual([
      expect.objectContaining({ ruleKey: 'nh.pb.decision', dueOn: '2027-06-18' }),
    ])
  })

  it('moves nothing for pending or refused selectmen rows', async () => {
    const app = await makeApplication(handle.db, world, { state: 'under_review' })
    await handle.db.insert(clocks).values(nhDecisionClock(app.applicationId, '2027-06-18'))
    await handle.db.insert(selectmenCertifications).values([
      {
        applicationId: app.applicationId,
        requestedOn: '2027-06-19',
        outcome: 'pending',
        recordedBy: world.staff.userId,
      },
      {
        applicationId: app.applicationId,
        requestedOn: '2027-06-20',
        outcome: 'refused',
        decidedOn: '2027-06-24',
        recordedBy: world.staff.userId,
      },
    ])
    await backfill()
    expect(await outcomes()).toEqual([])
  })

  it('runs twice without a second row', async () => {
    const app = await makeApplication(handle.db, world, { state: 'denied' })
    await handle.db.execute(refusalRowSql(app.applicationId))
    await backfill()
    await backfill()
    expect(await outcomes()).toHaveLength(1)
  })

  it('keeps the due date of a running Maine building permit decision clock across the outcomes migrations', async () => {
    const app = await makeApplication(handle.db, world, { state: 'under_review' })
    await handle.db
      .insert(clocks)
      .values(decisionClock(app.applicationId, 'me.bp.decision', '2027-03-31', 'running'))
    await backfill()
    const [clock] = await handle.db
      .select()
      .from(clocks)
      .where(eq(clocks.applicationId, app.applicationId))
    expect(clock).toMatchObject({ currentDue: '2027-03-31', status: 'running' })
    expect(await outcomes()).toEqual([])
  })
})

describe('shownOutcomeOf', () => {
  it('shows a fired outcome only when its rule shows the outcome', async () => {
    const applicationId = (await makeApplication(handle.db, world, { state: 'denied' }))
      .applicationId
    const requested = (await makeApplication(handle.db, world, { state: 'decided' })).applicationId
    const unknown = (await makeApplication(handle.db, world, { state: 'denied' })).applicationId
    setActivePackForTest(XX_OPERATION_OF_LAW)
    await handle.db.transaction((tx) =>
      recordFiredOutcome(tx, {
        applicationId,
        ruleKey: 'xx.bp.decision',
        ruleVersion: 1,
        trigger: 'automatic',
        result: 'refused',
        dueOn: d('2027-03-22'),
        firedOn: d('2027-03-23'),
      }),
    )
    expect(await shownOutcomeOf(handle.db, applicationId)).toEqual({
      result: 'refused',
      firedOn: '2027-03-23',
    })
    await handle.db.transaction((tx) =>
      recordFiredOutcome(tx, {
        applicationId: requested,
        ruleKey: 'xx.zba.hearing',
        ruleVersion: 1,
        trigger: 'on_request',
        result: 'approved',
        dueOn: d('2027-04-16'),
        firedOn: d('2027-04-20'),
      }),
    )
    expect(await shownOutcomeOf(handle.db, requested)).toBeNull()
    await handle.db.transaction((tx) =>
      recordFiredOutcome(tx, {
        applicationId: unknown,
        ruleKey: 'xx.gone',
        ruleVersion: 1,
        trigger: 'automatic',
        result: 'refused',
        dueOn: d('2027-03-22'),
        firedOn: d('2027-03-23'),
      }),
    )
    expect(await shownOutcomeOf(handle.db, unknown)).toBeNull()
  })
})
