import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, auditLog, caseTransitions } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import {
  type ApplicationMoveRequest,
  moveApplication,
} from '@/features/lifecycle/kinds/applicationMoves'
import { permitVolumeReport } from '@/features/reports/permitVolume'
import { permitVolumeSheet } from '@/features/reports/reportSheets'
import { sheetCsv } from '@/features/reports/sheet'
import type { PermitWorld } from '@/test/applicationFixtures'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { submittedTrade } from '@/test/ledgerFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const RANGE = { from: '2027-01-01' as CivilDate, to: '2027-12-31' as CivilDate }

let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    starters: ['nh.starter.electrical', 'nh.starter.building'],
  })
})
afterAll(async () => {
  await handle.drop()
})

async function move(
  applicationId: string,
  actor: AnyActor,
  request: Pick<ApplicationMoveRequest, 'purpose' | 'outcome'>,
  days: { effectiveOn: string; recordedOn: string },
): Promise<void> {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const moved = await handle.db.transaction((tx) =>
    moveApplication(
      tx,
      actor,
      {
        applicationId,
        expectedRowVersion: row?.rowVersion ?? 0,
        effectiveOn: days.effectiveOn as CivilDate,
        ...request,
      },
      signal,
      at(days.recordedOn),
    ),
  )
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(moved.error))
}

async function filedOn(day: string): Promise<string> {
  return (await submittedTrade(handle.db, world, at(day))).applicationId
}

async function monthOf(month: string) {
  const result = await permitVolumeReport(handle.db, world.staff, RANGE, signal)
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
  const row = result.value.find((r) => r.month === month && r.type === 'EL')
  return { denied: row?.denied ?? 0, withdrawn: row?.withdrawn ?? 0 }
}

describe('permit volume endings recorded through the lifecycle', () => {
  it('counts a denial in the month of its effective date, not the month it was recorded', async () => {
    const id = await filedOn('2027-05-03')
    await move(
      id,
      world.staff,
      { purpose: 'complete' },
      { effectiveOn: '2027-05-04', recordedOn: '2027-05-04' },
    )
    await move(
      id,
      world.staff,
      { purpose: 'decide', outcome: 'denied' },
      { effectiveOn: '2027-05-28', recordedOn: '2027-06-02' },
    )
    const [recorded] = await handle.db
      .select({ effectiveOn: caseTransitions.effectiveOn, key: caseTransitions.transitionKey })
      .from(caseTransitions)
      .where(eq(caseTransitions.caseId, id))
      .orderBy(caseTransitions.seq)
      .offset(1)
    expect(recorded?.effectiveOn).toBe('2027-05-28')
    expect({ may: await monthOf('2027-05'), june: await monthOf('2027-06') }).toEqual({
      may: { denied: 1, withdrawn: 0 },
      june: { denied: 0, withdrawn: 0 },
    })
  })

  it('counts a withdrawal as withdrawn and an expiry as neither', async () => {
    const withdrawn = await filedOn('2027-08-02')
    await move(
      withdrawn,
      world.staff,
      { purpose: 'withdraw' },
      { effectiveOn: '2027-08-05', recordedOn: '2027-08-05' },
    )
    const { applicationId: expired } = await makeApplication(
      handle.db,
      world,
      { state: 'decided', receivedDate: '2027-08-02', decidedOn: '2027-08-04' },
      at('2027-08-02'),
      'EL',
    )
    await move(
      expired,
      SYSTEM_ACTOR,
      { purpose: 'expire' },
      { effectiveOn: '2027-08-20', recordedOn: '2027-08-20' },
    )
    const [row] = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, expired))
    expect(row?.state).toBe('expired')
    expect(await monthOf('2027-08')).toEqual({ denied: 0, withdrawn: 1 })
  })

  it('counts a discarded draft as withdrawn in the month of its discard in the town time zone', async () => {
    const { applicationId } = await makeApplication(handle.db, world, {}, at('2027-09-28'), 'EL')
    const [row] = await handle.db
      .select({ rowVersion: applications.rowVersion })
      .from(applications)
      .where(eq(applications.id, applicationId))
    const { deleteDraftAction } = await import(
      '@/app/(public)/portal/applications/[applicationId]/endingActions'
    )
    const sent = await postAction(
      handle.db,
      world.applicant,
      deleteDraftAction,
      { applicationId, expectedRowVersion: String(row?.rowVersion ?? 0) },
      at('2027-09-30'),
    )
    expect(sent).toMatchObject({ ok: true })
    await handle.db
      .update(auditLog)
      .set({ at: new Date('2027-10-01T02:00:00Z') })
      .where(
        and(eq(auditLog.entityId, applicationId), eq(auditLog.action, 'application.transition')),
      )
    expect({ september: await monthOf('2027-09'), october: await monthOf('2027-10') }).toEqual({
      september: { denied: 0, withdrawn: 1 },
      october: { denied: 0, withdrawn: 0 },
    })
  })
})

const electrical = (patch: Parameters<typeof makeApplication>[2]) =>
  makeApplication(handle.db, world, patch, new Date('2027-03-02T15:00:00Z'), 'EL')

describe('permit volume', () => {
  it('three electrical permits received in March 2027 and two issued count 3 and 2', async () => {
    await electrical({ receivedDate: '2027-03-03', issuedOn: '2027-03-09' })
    await electrical({ receivedDate: '2027-03-10', issuedOn: '2027-03-20' })
    await electrical({ receivedDate: '2027-03-15' })
    const result = await permitVolumeReport(handle.db, world.staff, RANGE, signal)
    if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
    const march = result.value.find((r) => r.month === '2027-03' && r.type === 'EL')
    expect(march).toMatchObject({ received: 3, issued: 2 })
  })

  it('an application received 2027-03-31T23:30 Eastern counts in March', async () => {
    const trade = await submittedTrade(handle.db, world, new Date('2027-04-01T03:30:00Z'))
    const [row] = await handle.db
      .select({ received: applications.receivedDate })
      .from(applications)
      .where(eq(applications.id, trade.applicationId))
    expect(row?.received).toBe('2027-03-31')
    const result = await permitVolumeReport(
      handle.db,
      world.staff,
      { from: '2027-03-31' as CivilDate, to: '2027-03-31' as CivilDate },
      signal,
    )
    if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
    expect(result.value.find((r) => r.month === '2027-03' && r.type === 'EL')?.received).toBe(1)
  })

  it('range over 1827 days is refused', async () => {
    const result = await permitVolumeReport(
      handle.db,
      world.staff,
      { from: '2020-01-01' as CivilDate, to: '2027-12-31' as CivilDate },
      signal,
    )
    expect(result).toEqual({ ok: false, error: 'range_too_long' })
  })

  it('reviewer is forbidden', async () => {
    const result = await permitVolumeReport(handle.db, world.reviewer, RANGE, signal)
    expect(result).toEqual({ ok: false, error: 'forbidden' })
  })

  it('csv has the documented header', () => {
    const csv = sheetCsv(
      permitVolumeSheet([
        {
          month: '2027-03',
          type: 'Fence',
          received: 1,
          issued: 0,
          closed: 0,
          denied: 0,
          withdrawn: 0,
          fields: {},
        },
      ]),
    )
    expect(csv.startsWith('Month,Type,Received,Issued,Closed,Denied,Withdrawn\r\n')).toBe(true)
    expect(csv).toContain('2027-03,Fence,1,0,0,0,0\r\n')
  })
})
