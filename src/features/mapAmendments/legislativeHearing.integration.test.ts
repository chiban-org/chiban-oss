import { and, eq, ne } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, hearings, legislativeHearings, noticeItems } from '@/db/schema'
import {
  markLegislativeHearingHeld,
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordRecommendation } from '@/features/mapAmendments/recordRecommendation'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { at, completedMapAmendment, heldCommissionHearing } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string

async function recommend(result: 'approve' | 'tie') {
  const made = await recordRecommendation(
    handle.db,
    world.staff,
    {
      applicationId: app,
      result,
      hearingId,
      votedOn: d('2027-03-10'),
      conditions: [],
      findings: 'Findings.',
      planFinding: result === 'approve' ? 'agrees_with_plan' : null,
      evidenceSummary: 'Evidence.',
      votes:
        result === 'tie'
          ? { for: 3, against: 3, abstain: 0, members: [] }
          : { for: 4, against: 2, abstain: 0, members: [] },
    },
    signal,
    at('2027-03-10'),
  )
  if (!made.ok) throw new Error(`recommend: ${made.error}`)
}

function transmit(transmittedOn: string, now = at('2027-03-25')) {
  return recordTransmittal(
    handle.db,
    world.staff,
    { applicationId: app, transmittedOn: d(transmittedOn) },
    signal,
    now,
  )
}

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

async function councilHearing(hearingOn: string) {
  const made = await scheduleLegislativeHearing(
    handle.db,
    world.staff,
    {
      applicationId: app,
      hearingOn: d(hearingOn),
      startsAtMinute: 1110,
      location: 'Council Chamber',
    },
    signal,
  )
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

describe('the transmittal and the council hearing', () => {
  it('derives only the council-stage items for a council hearing', async () => {
    await recommend('approve')
    expect((await transmit('2027-03-20')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ substep: 'with_legislative_body' })
    const { noticeSetId } = await councilHearing('2027-05-06')
    expect(await itemKeys(noticeSetId)).toEqual([
      'xx.ma.notice.council_mail',
      'xx.ma.notice.council_posting',
    ])
    expect(await itemDue(noticeSetId, 'xx.ma.notice.council_posting')).toBe('2027-04-22')
    const panel = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-03-25'))
    expect(panel?.council).toMatchObject({
      transmittalText: 'Sent to the legislative body on March 20, 2027.',
      offersTransmittal: false,
      offersHearing: false,
      hearings: [{ text: 'Council hearing May 6, 2027, scheduled', scheduled: true }],
    })
  })

  it('re-derives the items when the council hearing moves', async () => {
    await recommend('approve')
    await transmit('2027-03-20')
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

  it('records the council hearing as held', async () => {
    await recommend('approve')
    await transmit('2027-03-20')
    const { legislativeHearingId } = await councilHearing('2027-05-06')
    const held = await markLegislativeHearingHeld(
      handle.db,
      world.staff,
      { legislativeHearingId, heldOn: d('2027-05-06') },
      signal,
      at('2027-05-07'),
    )
    expect(held.ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(legislativeHearings)
      .where(eq(legislativeHearings.id, legislativeHearingId))
    expect(row).toMatchObject({ status: 'held', heldOn: '2027-05-06' })
  })

  it('refuses a transmittal dated before the recommendation', async () => {
    await recommend('approve')
    const refused = await transmit('2027-03-09')
    expect(refused.ok ? null : refused.error).toBe('before_recommendation')
  })

  it('refuses a transmittal while only a tie is recorded', async () => {
    await recommend('tie')
    const refused = await transmit('2027-03-20')
    expect(refused.ok ? null : refused.error).toBe('no_recommendation')
  })

  it('refuses a council hearing before the transmittal', async () => {
    await recommend('approve')
    const refused = await scheduleLegislativeHearing(
      handle.db,
      world.staff,
      {
        applicationId: app,
        hearingOn: d('2027-05-06'),
        startsAtMinute: 1110,
        location: 'Council Chamber',
      },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('not_transmitted')
  })

  it('records a transmittal on a case whose outcome already fired, without a substep', async () => {
    await recommend('approve')
    await handle.db
      .update(applications)
      .set({ state: 'decided', substep: null, decidedOn: '2027-06-08' })
      .where(eq(applications.id, app))
    expect((await transmit('2027-03-20', at('2027-06-13'))).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'decided', substep: null })
  })

  it('keeps council-stage items off the commission hearing set', async () => {
    const [hearing] = await handle.db.select().from(hearings).where(eq(hearings.id, hearingId))
    expect(await itemKeys(hearing?.noticeSetId ?? '')).toEqual([
      'xx.ma.notice.mail',
      'xx.ma.notice.posting',
      'xx.ma.notice.publication',
    ])
  })

  it('offers and accepts no council hearing once the legislative body has acted', async () => {
    await recommend('approve')
    expect((await transmit('2027-03-20')).ok).toBe(true)
    const acted = await recordLegislativeAction(
      handle.db,
      world.staff,
      {
        applicationId: app,
        votedOn: d('2027-03-22'),
        result: 'adopted',
        path: 'adopted_recommendation',
        conditions: [],
        findings: '',
        planFinding: 'agrees_with_plan',
        votesYes: 5,
        votesNo: 2,
        bodySize: 7,
      },
      signal,
      at('2027-03-22'),
    )
    expect(acted.ok).toBe(true)
    const panel = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-03-25'))
    expect(panel?.council.offersHearing).toBe(false)
    const refused = await scheduleLegislativeHearing(
      handle.db,
      world.staff,
      { applicationId: app, hearingOn: d('2027-05-06'), startsAtMinute: 1110, location: 'Chamber' },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('already_acted')
    expect(await handle.db.select().from(legislativeHearings)).toEqual([])
  })
})
