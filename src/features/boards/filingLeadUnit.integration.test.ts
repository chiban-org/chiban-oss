import { NH_PACK } from '@packs/nh'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { setAcceptanceMeeting } from '@/features/boards/acceptance'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import {
  type BoardWorld,
  boardIdSql,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueFixtureList } from '@/test/listFixtures'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
const LEAD_KEY = 'nh.pb.filing_lead'

function nhWithBusinessDayLead(): StatePack {
  const rules = NH_PACK.manifest.rules.map((r) =>
    r.key === LEAD_KEY && r.kind === 'clock'
      ? { ...r, length: { unit: 'business_days' as const, value: 15 } }
      : r,
  )
  return { ...NH_PACK, manifest: PackManifestSchema.parse({ ...NH_PACK.manifest, rules }) }
}

let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
  setActivePackForTest(nhWithBusinessDayLead())
  const closed = await addOneOffClosure(
    handle.db,
    world.admin,
    { closedOn: '2027-04-01' as CivilDate, reason: 'Boiler repair' },
    signal,
    new Date('2027-03-15T12:00:00Z'),
  )
  expect(closed.ok).toBe(true)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filed(received: string) {
  const applicationId = await submitBoardApplication(handle.db, world, world.pbTypeKey, received)
  await recordNoRegionalImpact(handle.db, world, applicationId)
  await issueFixtureList(handle.db, world, applicationId, received)
  return applicationId
}

async function setMeeting(applicationId: string, date: string) {
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) =>
      and(equals(m.meetingDate, date), equals(m.boardId, boardIdSql('planning_board'))),
  })
  return await setAcceptanceMeeting(
    handle.db,
    world.staff,
    { applicationId, meetingId: rows[0]?.id ?? '' },
    signal,
  )
}

describe('a filing lead declared in business days', () => {
  it('counts back 15 business days past the town closure', async () => {
    const id = await filed('2027-03-23')
    expect(await setMeeting(id, '2027-04-14')).toEqual(ok({ lastFilingDay: '2027-03-23' }))
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
    expect(rows.find((c) => c.ruleKey === LEAD_KEY)).toMatchObject({
      status: 'met',
      lengthUnit: 'business_days',
      currentDue: '2027-03-23',
    })
  })

  it('refuses a filing a day later and suggests a meeting that accepts it', async () => {
    const id = await filed('2027-03-24')
    expect(await setMeeting(id, '2027-04-14')).toEqual({
      ok: false,
      error: { filedTooLate: { lastFilingDay: '2027-03-23', earliestMeeting: '2027-04-28' } },
    })
    expect(await setMeeting(id, '2027-04-28')).toEqual(ok({ lastFilingDay: '2027-04-07' }))
  })
})
