import { and, eq, ne } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hearings, legislativeHearings, noticeItems } from '@/db/schema'
import {
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/hearings/legislativeHearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { adopt } from '@/test/mapAmendmentMoves'
import {
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string

async function itemKeys(setId: string): Promise<string[]> {
  const rows = await handle.db
    .select({ key: noticeItems.requirementKey })
    .from(noticeItems)
    .where(and(eq(noticeItems.setId, setId), ne(noticeItems.source, 'town_setting')))
  return [...new Set(rows.map((r) => r.key))].sort()
}

async function itemDue(setId: string, key: string): Promise<string | undefined> {
  const [row] = await handle.db
    .select({ dueOn: noticeItems.dueOn })
    .from(noticeItems)
    .where(and(eq(noticeItems.setId, setId), eq(noticeItems.requirementKey, key)))
  return row?.dueOn
}

function schedule(hearingOn: string, applicationId = app) {
  return scheduleLegislativeHearing(
    handle.db,
    world.staff,
    { applicationId, hearingOn: d(hearingOn), startsAtMinute: 1110, location: 'Council Chamber' },
    signal,
  )
}

async function councilHearing(hearingOn: string) {
  const made = await schedule(hearingOn)
  if (!made.ok) throw new Error(`council hearing: ${JSON.stringify(made.error)}`)
  return made.value
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  hearingId = (await heldCommissionHearing(handle.db, world, app)).hearingId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the council hearing on the runner', () => {
  it('derives only the council-stage items for a council hearing', async () => {
    await recommend(handle.db, world, app, hearingId)
    await transmit(handle.db, world, app)
    const { noticeSetId } = await councilHearing('2027-05-06')
    expect(await itemKeys(noticeSetId)).toEqual([
      'xx.ma.notice.council_mail',
      'xx.ma.notice.council_posting',
    ])
    expect(await itemDue(noticeSetId, 'xx.ma.notice.council_posting')).toBe('2027-04-22')
  })

  it('re-derives the items when the council hearing moves', async () => {
    await recommend(handle.db, world, app, hearingId)
    await transmit(handle.db, world, app)
    const first = await councilHearing('2027-05-06')
    const moved = await moveLegislativeHearing(
      handle.db,
      world.staff,
      {
        legislativeHearingId: first.legislativeHearingId,
        hearingOn: d('2027-05-20'),
        startsAtMinute: 1110,
        location: 'Council Chamber',
      },
      signal,
    )
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    const [old] = await handle.db
      .select()
      .from(legislativeHearings)
      .where(eq(legislativeHearings.id, first.legislativeHearingId))
    expect(old).toMatchObject({ status: 'moved', movedTo: moved.value.legislativeHearingId })
    expect(await itemDue(moved.value.noticeSetId, 'xx.ma.notice.council_posting')).toBe(
      '2027-05-06',
    )
  })

  it('refuses a council hearing before the transmittal', async () => {
    await recommend(handle.db, world, app, hearingId)
    const refused = await schedule('2027-05-06')
    expect(refused.ok ? null : refused.error).toBe('not_transmitted')
  })

  it('refuses a council hearing while the case is still with the commission', async () => {
    const refused = await schedule('2027-05-06')
    expect(refused.ok ? null : refused.error).toBe('not_transmitted')
  })

  it('keeps council-stage items off the commission hearing set', async () => {
    const [hearing] = await handle.db.select().from(hearings).where(eq(hearings.id, hearingId))
    expect(await itemKeys(hearing?.noticeSetId ?? '')).toEqual([
      'xx.ma.notice.mail',
      'xx.ma.notice.posting',
      'xx.ma.notice.publication',
    ])
  })

  it('accepts no council hearing once the legislative body has acted', async () => {
    await recommend(handle.db, world, app, hearingId)
    await transmit(handle.db, world, app)
    expect(
      (
        await adopt(handle.db, world, app, {
          votedOn: '2027-03-22',
          plan_finding: 'agrees_with_plan',
        })
      ).ok,
    ).toBe(true)
    const refused = await schedule('2027-05-06')
    expect(refused.ok ? null : refused.error).toBe('already_acted')
    expect(await handle.db.select().from(legislativeHearings)).toEqual([])
  })
})
