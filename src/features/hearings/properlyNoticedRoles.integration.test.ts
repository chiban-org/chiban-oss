import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { recordDetermination } from '@/features/determinations/record'
import { markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, boardIdSql, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { proveEverything } from '@/test/noticeFixtures'
import { xxConditionalOwnerPack } from '@/test/packs/xx/conditionalOwner'
import { drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const pack = xxConditionalOwnerPack()
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack,
    classificationKey: 'xx.board_variance',
    zbaMeetings: ['2027-04-15'],
  })
})
afterEach(async () => {
  await handle.drop()
})

async function answer(applicationId: string, value: 'inside' | 'outside') {
  const recorded = await recordDetermination(
    handle.db,
    world.staff,
    { applicationId, key: 'xx.wetland_buffer', answer: value, reason: '', supplierKey: null },
    signal,
  )
  if (!recorded.ok) throw new Error(JSON.stringify(recorded.error))
}

async function provedHearing(applicationId: string): Promise<string> {
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) =>
      and(eq(m.meetingDate, '2027-04-15'), eq(m.boardId, boardIdSql('zba'))),
  })
  const scheduled = await scheduleHearing(
    handle.db,
    world.staff,
    { applicationId, meetingId: rows[0]?.id ?? '', kind: 'public_hearing' },
    signal,
  )
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error))
  return scheduled.value.hearingId
}

async function proveAndMark(applicationId: string, hearingId: string) {
  const [row] = await handle.db.query.hearings.findMany({
    where: (h, { eq }) => eq(h.id, hearingId),
  })
  await proveEverything(
    handle.db,
    world,
    applicationId,
    row?.noticeSetId ?? '',
    '2027-03-20' as CivilDate,
    new Date('2027-03-25T16:00:00Z'),
  )
  return await markProperlyNoticed(
    handle.db,
    world.staff,
    hearingId,
    signal,
    new Date('2027-04-10T16:00:00Z'),
  )
}

describe('marking a hearing properly noticed after a determination makes a role required', () => {
  it('marks it when the notices reach every required role', async () => {
    const id = await submitXxVariance(handle.db, world)
    await answer(id, 'outside')
    expect((await drawAndIssueList(handle.db, world, id)).ok).toBe(true)
    const hearingId = await provedHearing(id)
    expect((await proveAndMark(id, hearingId)).ok).toBe(true)
  })

  it('refuses while the hearing notices leave out the owners the new answer requires', async () => {
    const id = await submitXxVariance(handle.db, world)
    await answer(id, 'outside')
    expect((await drawAndIssueList(handle.db, world, id)).ok).toBe(true)
    const hearingId = await provedHearing(id)
    await answer(id, 'inside')
    expect(await proveAndMark(id, hearingId)).toEqual({
      ok: false,
      error: { missingRequiredRecipients: ['abutter_owner'] },
    })
  })
})
