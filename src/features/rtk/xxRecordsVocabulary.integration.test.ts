import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions, clocks } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { logRequest } from '@/features/rtk/requests'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_RECORDS_REOPENING } from '@/test/packs/xx/recordsVocabulary'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
let handle: TestDb
let custodian: Actor
let admin: Actor

beforeEach(async () => {
  setActivePackForTest(XX_RECORDS_REOPENING)
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function xxVocabRequest(receivedOn: string): Promise<CaseRef> {
  const logged = await logRequest(
    handle.db,
    custodian,
    { receivedOn: d(receivedOn), receivedVia: 'email', description: 'Harbour survey' },
    signal,
    at(receivedOn),
  )
  if (!logged.ok) throw new Error(logged.error)
  return { kind: 'records_request', id: logged.value.requestId }
}

function moveOn(ref: CaseRef, purpose: 'deny' | 'reopen', on: string, actor: Actor = custodian) {
  return handle.db.transaction((tx) =>
    moveCase(tx, actor, { case: ref, purpose, effectiveOn: d(on) }, signal, at(on)),
  )
}

async function lastMoveOf(ref: CaseRef) {
  const [move] = await handle.db
    .select()
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseKind, ref.kind), eq(caseTransitions.caseId, ref.id)))
    .orderBy(desc(caseTransitions.seq))
  if (move === undefined) throw new Error('no move')
  return move
}

async function openXxRecordsAppeal(ref: CaseRef, filedOn: string): Promise<string> {
  const denial = await lastMoveOf(ref)
  const opened = await handle.db.transaction((tx) =>
    openAppeal(
      tx,
      admin,
      {
        routeKey: 'xx.records_appeal',
        parent: { moveId: denial.id },
        filedOn: d(filedOn),
        appellantName: 'Requester',
      },
      signal,
      at(filedOn),
    ),
  )
  if (!opened.ok) throw new Error(opened.error)
  return opened.value.appealId
}

async function appealMove(appealId: string, transitionKey: string, on: string) {
  const ref: CaseRef = { kind: 'appeal', id: appealId }
  const row = await loadCaseRow(handle.db, ref)
  const moved = await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey,
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: on },
        effectiveOn: d(on),
        decidedBy: { kind: 'person', userId: admin.userId },
        recordedBy: admin,
      },
      signal,
      at(on),
    ),
  )
  if (!moved.ok) throw new Error(moved.error)
}

async function deniedThenOrderedXxRequest(receivedOn: string, orderedOn: string) {
  const r = await xxVocabRequest(receivedOn)
  await moveOn(r, 'deny', '2027-01-08')
  await appealMove(await openXxRecordsAppeal(r, '2027-01-20'), 'order_production', orderedOn)
  return r
}

async function clockOf(ref: CaseRef, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)),
    )
  return row
}

describe('a records supervisor order reopening a denied request on the xx pack', () => {
  it('reopens a denied request on the supervisor order through the appeal', async () => {
    const r = await xxVocabRequest('2027-01-05')
    expect(await moveOn(r, 'deny', '2027-01-08')).toMatchObject({ ok: true })
    const appealId = await openXxRecordsAppeal(r, '2027-01-20')
    await appealMove(appealId, 'order_production', '2027-02-10')
    expect(await loadCaseRow(handle.db, r)).toMatchObject({ state: 'open' })
    expect(await lastMoveOf(r)).toMatchObject({
      transitionKey: 'reopen_by_order',
      effectiveOn: '2027-02-10',
    })
  })

  it('starts the reopened promptly clock, without the earlier denial meeting it', async () => {
    const r = await deniedThenOrderedXxRequest('2027-01-05', '2027-02-10')
    expect(await clockOf(r, 'xx.rtk.promptly')).toMatchObject({ status: 'stopped' })
    expect(await clockOf(r, 'xx.rtk.promptly_reopened')).toMatchObject({
      status: 'running',
      startDate: '2027-02-10',
      currentDue: null,
    })
  })

  it('refuses the reopening move to staff directly', async () => {
    const r = await xxVocabRequest('2027-01-05')
    await moveOn(r, 'deny', '2027-01-08')
    expect(await moveOn(r, 'reopen', '2027-02-10')).toEqual({ ok: false, error: 'forbidden' })
  })
})
