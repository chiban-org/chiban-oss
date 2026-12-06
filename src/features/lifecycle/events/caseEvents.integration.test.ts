import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, documents } from '@/db/schema'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { startClocksWhenPackUses } from '@/features/clocks/startClocks'
import { markInspectionClocksMet } from '@/features/clocks/triggeredClocks'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_EVENT_RULES } from '@/test/packs/xx/eventRules'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const COUNTER_TYPE = 'DI'
const HEARING_DAY = '2027-04-06' as CivilDate
const HEARING_CLOCK = 'xx.pb.decision_after_hearing'

let handle: TestDb
let world: AppLifecycleWorld
let boardCase: CaseRef

const ref = (id: string): CaseRef => ({ kind: 'application', id })

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_EVENT_RULES)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    COUNTER_TYPE,
    appTypeBody({
      key: COUNTER_TYPE,
      prefix: COUNTER_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision', 'xx.bp.validity', 'xx.bp.completeness'],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'issuance',
        reviewRequired: false,
        switches: { 'xx.direct_issue': true },
      },
    }),
  )
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review' },
    at('2027-04-01'),
    'VAR',
  )
  boardCase = ref(made.applicationId)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const eventsOf = (target: CaseRef) => caseEventsFor(handle.db, target)

async function clockRows(target: CaseRef, ruleKey: string) {
  return (await clocksForCase(handle.db, target))
    .filter((c) => c.ruleKey === ruleKey)
    .map((c) => ({ startDate: c.startDate, currentDue: c.currentDue, status: c.status }))
}

async function counterPermit(): Promise<CaseRef> {
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), COUNTER_TYPE)
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  return ref(made.applicationId)
}

async function issueOn(target: CaseRef, day: string) {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, target.id))
  const moved = await handle.db.transaction((tx) =>
    moveApplication(
      tx,
      world.staff,
      {
        applicationId: target.id,
        purpose: 'issue',
        coreTarget: 'issued',
        expectedRowVersion: row?.rowVersion ?? 0,
        effectiveOn: day as CivilDate,
      },
      signal,
      at(day),
    ),
  )
  expect(moved.ok).toBe(true)
}

const passFinalInspection = (target: CaseRef, day: string) =>
  handle.db.transaction((tx) =>
    markInspectionClocksMet(tx, target.id, day as CivilDate, 'passed', signal),
  )

const emitInOwnTransaction = (target: CaseRef, event: string, day: CivilDate) =>
  handle.db.transaction((tx) => startClocksWhenPackUses(tx, target.id, event, day, signal))

async function caseRowIsFree(target: CaseRef): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${target.id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe('events on a runner application', () => {
  it('starts hearing_held clocks on a pinned case through the event log', async () => {
    const core = await makeApplication(
      handle.db,
      world,
      { state: 'under_review' },
      at('2027-04-01'),
      'VAR',
    )
    await handle.db
      .update(applications)
      .set({ lifecycleKey: null, lifecycleVersion: null })
      .where(eq(applications.id, core.applicationId))
    await emitInOwnTransaction(ref(core.applicationId), 'hearing_held', HEARING_DAY)
    const due = (await clockRows(ref(core.applicationId), HEARING_CLOCK))[0]?.currentDue
    await emitInOwnTransaction(boardCase, 'hearing_held', HEARING_DAY)
    expect(await eventsOf(boardCase)).toContainEqual(
      expect.objectContaining({
        key: 'hearing_held',
        effectiveOn: HEARING_DAY,
        source: 'reserved',
      }),
    )
    expect(await clockRows(boardCase, HEARING_CLOCK)).toEqual([
      { startDate: HEARING_DAY, currentDue: due, status: 'running' },
    ])
  })

  it('writes the application aliases beside the reserved events', async () => {
    const permit = await counterPermit()
    await issueOn(permit, '2027-03-12')
    expect((await eventsOf(permit)).map((e) => e.key)).toEqual([
      'received',
      'application_received',
      'completed',
      'issued',
      'permit_issued',
    ])
  })

  it('meets a clock by an inspection passed after it started', async () => {
    const permit = await counterPermit()
    await issueOn(permit, '2027-03-12')
    await passFinalInspection(permit, '2027-06-01')
    expect(await clockRows(permit, 'xx.bp.validity')).toEqual([
      expect.objectContaining({ status: 'met' }),
    ])
  })

  it('does not meet a clock by an inspection passed before it started', async () => {
    const permit = await counterPermit()
    await passFinalInspection(permit, '2027-03-02')
    await issueOn(permit, '2027-03-12')
    expect(await clockRows(permit, 'xx.bp.validity')).toEqual([
      expect.objectContaining({ status: 'running' }),
    ])
  })

  it('waits for an office closure edit before it locks the case', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = emitInOwnTransaction(boardCase, 'hearing_held', HEARING_DAY)
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(boardCase)
    await closure.commit()
    await running
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('takes the closure lock before the case row when a decision notice is recorded', async () => {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'decided' },
      at('2027-04-14'),
      'BP',
    )
    const [doc] = await handle.db
      .insert(documents)
      .values({
        recordKind: 'application',
        recordId: made.applicationId,
        title: 'Notice of decision',
        docKind: 'attachment',
        createdByKind: 'system',
      })
      .returning({ id: documents.id })
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = recordDecisionNotice(
      handle.db,
      world.staff,
      {
        applicationId: made.applicationId,
        documentId: doc?.id ?? '',
        mailedOn: '2027-04-20' as CivilDate,
      },
      signal,
      at('2027-04-21'),
    )
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(ref(made.applicationId))
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
