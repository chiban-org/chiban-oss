import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks, operationOfLawOutcomes } from '@/db/schema'
import { recordSelectmenCertification } from '@/features/boards/certification'
import { boardPanelClocks } from '@/features/boards/panelClocks'
import { scheduleHearing } from '@/features/hearings/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type BoardWorld,
  boardIdSql,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const HEARING_DATE = '2027-04-15'
let handle: TestDb
let world: BoardWorld
let applicationId: string

beforeAll(() => {
  setActivePackForTest(XX_OPERATION_OF_LAW)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack: XX_OPERATION_OF_LAW,
    classificationKey: 'xx.board_variance',
  })
  applicationId = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await issueListWithRecipients(handle.db, world, applicationId, [recipient(1), recipient(2)])
  const meeting = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) =>
      and(equals(m.meetingDate, HEARING_DATE), equals(m.boardId, boardIdSql('zba'))),
  })
  const scheduled = await scheduleHearing(
    handle.db,
    world.staff,
    { applicationId, meetingId: meeting[0]?.id ?? '', kind: 'public_hearing' },
    signal,
  )
  expect(scheduled.ok).toBe(true)
})
afterEach(async () => {
  await handle.drop()
})

async function appOf(id: string) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  return row
}

describe('an on-request operation-of-law rule on the variance hearing deadline', () => {
  it('certifies a variance whose hearing deadline ran out and records an on-request approval', async () => {
    expect(
      await recordSelectmenCertification(
        handle.db,
        world.staff,
        {
          applicationId,
          requestedOn: d('2027-04-19'),
          outcome: 'certified',
          decidedOn: d('2027-04-20'),
        },
        signal,
      ),
    ).toEqual({ ok: true, value: undefined })
    expect(await appOf(applicationId)).toMatchObject({
      state: 'decided',
      substep: 'certified_by_selectmen',
    })
    expect(await handle.db.select().from(operationOfLawOutcomes)).toEqual([
      expect.objectContaining({
        ruleKey: 'xx.zba.hearing',
        trigger: 'on_request',
        result: 'approved',
        dueOn: '2027-04-16',
        firedOn: '2027-04-20',
      }),
    ])
  })

  it('marks the hearing clock met when the certification decides the application', async () => {
    await recordSelectmenCertification(
      handle.db,
      world.staff,
      {
        applicationId,
        requestedOn: d('2027-04-19'),
        outcome: 'certified',
        decidedOn: d('2027-04-20'),
      },
      signal,
    )
    const [hearing] = await handle.db
      .select()
      .from(clocks)
      .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, 'xx.zba.hearing')))
    expect(hearing).toMatchObject({ status: 'met', metOn: '2027-04-20' })
  })

  it('refuses a request before the hearing deadline runs out', async () => {
    expect(
      await recordSelectmenCertification(
        handle.db,
        world.staff,
        { applicationId, requestedOn: d('2027-04-16'), outcome: 'certified' },
        signal,
      ),
    ).toEqual({ ok: false, error: 'clock_not_overdue' })
  })

  it('offers the request on the board panel', async () => {
    expect((await boardPanelClocks(handle.db, applicationId)).decisionOpen).toBe(true)
  })

  it('offers no request on a submitted application whose clock is running', async () => {
    const submitted = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-03')
    expect((await appOf(submitted))?.state).toBe('submitted')
    expect((await boardPanelClocks(handle.db, submitted)).decisionOpen).toBe(false)
  })
})
