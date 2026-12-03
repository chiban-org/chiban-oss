import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { renderNoticeLetters } from '@/features/hearings/noticeLetters'
import { scheduleLegislativeHearing } from '@/features/mapAmendments/legislativeHearing'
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

async function councilSet(): Promise<string> {
  const council = await scheduleLegislativeHearing(
    handle.db,
    world.staff,
    { applicationId: app, hearingOn: d('2027-05-06') },
    signal,
  )
  if (!council.ok) throw new Error(JSON.stringify(council.error))
  return council.value.noticeSetId
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

describe('the council hearing notice letters', () => {
  it('prints one letter per mailed recipient, naming the council and the hearing date', async () => {
    const letters = await renderNoticeLetters(handle.db, world.staff, await councilSet(), signal)
    if (!letters.ok) throw new Error(letters.error)
    const text = oneLine(await pdfWording(letters.value))
    expect(text).toContain(
      'Vellmora Council will hold a public hearing on May 6, 2027 at Not recorded, Not recorded.',
    )
    expect(text).toContain('Dear Recipient 1, 1 Heron Lane, Alder Pond NH 03999: application')
    expect(text.match(/Dear /g)).toHaveLength(1)
  })

  it('refuses a user who may not record board business', async () =>
    expect(
      await renderNoticeLetters(handle.db, world.reviewer, await councilSet(), signal),
    ).toEqual({ ok: false, error: 'forbidden' }))
})
