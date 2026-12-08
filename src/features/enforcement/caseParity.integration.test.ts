import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, enforcementCases, recordEvents } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { attachComplaint } from '@/features/enforcement/complaintAttach'
import { recordComplaint } from '@/features/enforcement/complaints'
import { withdrawFinding } from '@/features/enforcement/findingChanges'
import { recordFinding } from '@/features/enforcement/findings'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { RETENTION_EVENTS_PACK } from '@/test/packs/retentionEventsPack'
import { seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T15:00:00Z')
let handle: TestDb
let staff: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(RETENTION_EVENTS_PACK)
  await seedParcelWorld(handle.db)
  staff = await staffActor(handle.db, 'staff')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowOf(caseId: string) {
  const [row] = await handle.db
    .select({
      status: enforcementCases.state,
      state: enforcementCases.state,
      stateCategory: enforcementCases.stateCategory,
      rowVersion: enforcementCases.rowVersion,
      openedOn: enforcementCases.openedOn,
      closedOn: enforcementCases.closedOn,
      closureReason: enforcementCases.closureReason,
    })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  return row
}

async function statusAudits(caseId: string) {
  return await handle.db
    .select({ before: auditLog.before, after: auditLog.after })
    .from(auditLog)
    .where(and(eq(auditLog.entityId, caseId), eq(auditLog.action, 'enforcement.case_status')))
    .orderBy(asc(auditLog.at))
}

async function actionsOf(caseId: string): Promise<string[]> {
  const rows = await handle.db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, caseId))
  return rows.map((r) => r.action)
}

async function closedEvents(caseId: string) {
  return await handle.db
    .select({ kind: recordEvents.kind, occurredOn: recordEvents.occurredOn })
    .from(recordEvents)
    .where(and(eq(recordEvents.caseId, caseId), eq(recordEvents.kind, 'case_closed')))
}

async function opened(location = '14 Birch Lane'): Promise<string> {
  const made = await openEnforcementCase(handle.db, staff, { locationText: location }, signal, NOW)
  if (!made.ok) throw new Error(made.error)
  return made.value.caseId
}

function move(
  caseId: string,
  purpose: Parameters<typeof moveEnforcementCase>[2]['purpose'],
  expectedRowVersion: number,
  reason?: string,
) {
  return moveEnforcementCase(
    handle.db,
    staff,
    { caseId, purpose, expectedRowVersion, ...(reason === undefined ? {} : { reason }) },
    signal,
    NOW,
  )
}

async function found(caseId: string): Promise<string> {
  const made = await recordFinding(
    handle.db,
    staff,
    {
      caseId,
      provisionKind: 'zoning_ordinance',
      provisionRef: 'Zoning Ordinance Section 4.2',
      facts: 'A shed was built in the setback.',
      inspectionDate: '2027-02-20',
    },
    signal,
    NOW,
  )
  if (!made.ok) throw new Error(made.error)
  return made.value.findingId
}

describe('enforcement case parity', () => {
  it('opens a case at intake with row version 1 and the opening audit', async () => {
    const caseId = await opened()
    expect(await rowOf(caseId)).toEqual({
      status: 'intake',
      state: 'intake',
      stateCategory: 'intake',
      rowVersion: 1,
      openedOn: '2027-03-02',
      closedOn: null,
      closureReason: null,
    })
    expect(await actionsOf(caseId)).toContain('enforcement.case_opened')
  })

  it('walks a case to closed with the same refusals, rows, audit and closing event', async () => {
    const caseId = await opened()
    expect(await move(caseId, 'investigate', 1)).toEqual({
      ok: true,
      value: { state: 'investigating', rowVersion: 2 },
    })
    expect(await move(caseId, 'find_violation', 2)).toEqual({
      ok: false,
      error: 'finding_required',
    })
    await found(caseId)
    expect(await rowOf(caseId)).toMatchObject({ status: 'violation_found', rowVersion: 3 })
    expect(await move(caseId, 'record_order', 3)).toEqual({
      ok: false,
      error: 'invalid_transition',
    })
    expect(await move(caseId, 'enter_court', 3)).toEqual({ ok: false, error: 'invalid_transition' })
    expect(await move(caseId, 'clear', 3)).toEqual({
      ok: false,
      error: 'invalid_transition',
    })
    expect(await move(caseId, 'resolve', 2)).toEqual({ ok: false, error: 'stale_version' })
    expect(await move(caseId, 'resolve', 3)).toEqual({
      ok: true,
      value: { state: 'resolved', rowVersion: 4 },
    })
    expect(await move(caseId, 'close', 4, '   ')).toEqual({
      ok: false,
      error: 'reason_required',
    })
    expect(await move(caseId, 'close', 4, ' Corrected ')).toEqual({
      ok: true,
      value: { state: 'closed', rowVersion: 5 },
    })
    expect(await rowOf(caseId)).toMatchObject({
      status: 'closed',
      state: 'closed',
      stateCategory: 'closed_other',
      closedOn: '2027-03-02',
      closureReason: 'Corrected',
    })
    expect(await closedEvents(caseId)).toEqual([{ kind: 'case_closed', occurredOn: '2027-03-02' }])
    expect(await statusAudits(caseId)).toEqual(
      expect.arrayContaining([
        { before: { status: 'intake' }, after: { status: 'investigating', reason: null } },
        { before: { status: 'violation_found' }, after: { status: 'resolved', reason: null } },
        { before: { status: 'resolved' }, after: { status: 'closed', reason: 'Corrected' } },
      ]),
    )
    expect(await move(caseId, 'investigate', 5)).toEqual({
      ok: false,
      error: 'invalid_transition',
    })
  })

  it('clears an investigating case and closes it from no violation', async () => {
    const caseId = await opened()
    await move(caseId, 'investigate', 1)
    expect(await move(caseId, 'clear', 2)).toEqual({
      ok: true,
      value: { state: 'no_violation', rowVersion: 3 },
    })
    expect(await rowOf(caseId)).toMatchObject({ state: 'no_violation', stateCategory: 'decided' })
    expect(await move(caseId, 'close', 3, 'Nothing found.')).toMatchObject({ ok: true })
    expect(await rowOf(caseId)).toMatchObject({ closureReason: 'Nothing found.' })
  })

  it('returns a case to investigation once its only finding is withdrawn', async () => {
    const caseId = await opened()
    await move(caseId, 'investigate', 1)
    const findingId = await found(caseId)
    const withdrawn = await withdrawFinding(
      handle.db,
      staff,
      { findingId, reason: 'Recorded on the wrong lot.' },
      signal,
      NOW,
    )
    expect(withdrawn).toEqual({ ok: true, value: { returnedToInvestigation: true } })
    expect(await rowOf(caseId)).toMatchObject({
      status: 'investigating',
      state: 'investigating',
      rowVersion: 4,
    })
    const returned = (await statusAudits(caseId)).filter(
      (a) => (a.before as { status: string }).status === 'violation_found',
    )
    expect(returned).toEqual([
      {
        before: { status: 'violation_found' },
        after: { status: 'investigating', reason: 'Every finding was withdrawn.' },
      },
    ])
  })

  it('refuses a person without the enforcement capability', async () => {
    const caseId = await opened()
    const finance = await staffActor(handle.db, 'finance')
    expect(
      await moveEnforcementCase(
        handle.db,
        finance,
        { caseId, purpose: 'investigate', expectedRowVersion: 1 },
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'forbidden' })
  })

  it('closes an untouched complaint shell when its complaint joins another case', async () => {
    const complaint = async (location: string) => {
      const made = await recordComplaint(
        handle.db,
        staff,
        {
          channel: 'staff_entry',
          locationText: location,
          description: 'A trailer is parked on the lot.',
          name: 'Pat Neighbor',
        },
        signal,
        NOW,
      )
      if (!made.ok) throw new Error(made.error)
      return made.value
    }
    const target = await complaint('14 Birch Lane')
    const moved = await complaint('14 Birch Lane, rear')
    expect(await rowOf(moved.caseId)).toMatchObject({ status: 'intake', rowVersion: 1 })
    const attached = await attachComplaint(
      handle.db,
      staff,
      { caseId: target.caseId, complaintId: moved.complaintId },
      signal,
    )
    expect(attached).toMatchObject({ ok: true })
    const reason = `Complaint ${moved.number} was moved to case EC-2027-0001.`
    expect(await rowOf(moved.caseId)).toMatchObject({
      status: 'closed',
      state: 'closed',
      rowVersion: 2,
      closureReason: reason,
    })
    expect(await closedEvents(moved.caseId)).toHaveLength(1)
    expect(await statusAudits(moved.caseId)).toEqual([
      { before: { status: 'intake' }, after: { status: 'closed', reason } },
    ])
  })
})
