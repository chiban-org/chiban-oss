import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderNoticeLetters } from '@/features/hearings/noticeLetters'
import {
  moveLegislativeHearing,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  await saveAndPublish(handle.db, world.admin, 'template', 'hearing-notice', {
    key: 'hearing-notice',
    label: 'Hearing notice',
    kind: 'hearing_notice',
    body: '{{board.name}} will hold a {{hearing.kindPhrase}} on {{meeting.date}} at {{meeting.time}}, {{meeting.location}}.\n\nDear {{notice.recipientName}}, {{notice.recipientAddress}}: application {{application.number}}.',
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

async function councilHearing() {
  const council = await scheduleLegislativeHearing(
    handle.db,
    world.staff,
    {
      applicationId: app,
      hearingOn: d('2027-05-06'),
      startsAtMinute: 1110,
      location: 'Council Chamber, 1 Main Street',
    },
    signal,
  )
  if (!council.ok) throw new Error(JSON.stringify(council.error))
  return council.value
}

async function councilSet(): Promise<string> {
  return (await councilHearing()).noticeSetId
}

async function letterText(setId: string): Promise<string> {
  const letters = await renderNoticeLetters(handle.db, world.staff, setId, signal)
  if (!letters.ok) throw new Error(letters.error)
  return oneLine(await pdfWording(letters.value))
}

describe('the council hearing notice letters', () => {
  it('prints one letter per mailed recipient, with the council hearing date, time and place', async () => {
    const text = await letterText(await councilSet())
    expect(text).toContain(
      'Vellmora Council will hold a public hearing on May 6, 2027 at 6:30 PM, Council Chamber, 1 Main Street.',
    )
    expect(text).toContain('Dear Recipient 1, 1 Heron Lane, Alder Pond NH 03999: application')
    expect(text.match(/Dear /g)).toHaveLength(1)
  })

  it('states the new date, time and place on the letters for a moved council hearing', async () => {
    const council = await councilHearing()
    const moved = await moveLegislativeHearing(
      handle.db,
      world.staff,
      {
        legislativeHearingId: council.legislativeHearingId,
        hearingOn: d('2027-05-13'),
        startsAtMinute: 1140,
        location: 'Grange Hall, 4 Elm Street',
      },
      signal,
    )
    if (!moved.ok) throw new Error(JSON.stringify(moved.error))
    expect(await letterText(moved.value.noticeSetId)).toContain(
      'Vellmora Council will hold a public hearing on May 13, 2027 at 7:00 PM, Grange Hall, 4 Elm Street.',
    )
  })

  it('refuses a user who may not record board business', async () =>
    expect(
      await renderNoticeLetters(handle.db, world.reviewer, await councilSet(), signal),
    ).toEqual({ ok: false, error: 'forbidden' }))
})
