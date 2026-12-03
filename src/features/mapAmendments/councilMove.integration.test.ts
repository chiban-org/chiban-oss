import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { proveEverything } from '@/test/noticeFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const CHAMBER = 'Council Chamber'
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let council: { legislativeHearingId: string; noticeSetId: string }

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  const made = await scheduleLegislativeHearing(
    handle.db,
    world.staff,
    { applicationId: app, hearingOn: d('2027-05-20'), startsAtMinute: 1110, location: CHAMBER },
    signal,
  )
  if (!made.ok) throw new Error(JSON.stringify(made.error))
  council = made.value
  await proveEverything(
    handle.db,
    world,
    app,
    council.noticeSetId,
    d('2027-04-20'),
    at('2027-04-20'),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function move(hearingOn: string, startsAtMinute: number, location: string) {
  return moveLegislativeHearing(
    handle.db,
    world.staff,
    {
      legislativeHearingId: council.legislativeHearingId,
      hearingOn: d(hearingOn),
      startsAtMinute,
      location,
    },
    signal,
  )
}

async function provedChannels(setId: string): Promise<string[]> {
  const status = await noticeStatus(handle.db, setId, signal)
  return [...new Set(status.items.filter((i) => i.proof !== null).map((i) => i.channel))].sort()
}

describe('moving a council hearing', () => {
  it('carries the proofs when only the date changes', async () => {
    const moved = await move('2027-05-27', 1110, CHAMBER)
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    expect(await provedChannels(moved.value.noticeSetId)).toEqual([
      'first_class_mail',
      'on_property_sign',
    ])
  })

  it('drops the mail and sign proofs when the place changes on the same date', async () => {
    const moved = await move('2027-05-20', 1110, 'Grange Hall')
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    expect(await provedChannels(moved.value.noticeSetId)).toEqual([])
  })

  it('drops the mail and sign proofs when the start time changes with the date', async () => {
    const moved = await move('2027-05-27', 1140, CHAMBER)
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    expect(await provedChannels(moved.value.noticeSetId)).toEqual([])
  })

  it('refuses a move that changes nothing', async () => {
    expect(await move('2027-05-20', 1110, CHAMBER)).toEqual({ ok: false, error: 'no_change' })
  })
})
