import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scheduleLegislativeHearing } from '@/features/mapAmendments/legislativeHearing'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationDocument,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const POSTING = 'xx.ma.notice.council_posting'
let handle: TestDb
let world: MapAmendmentWorld
let app: string

async function councilNotices() {
  const panel = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-04-20'))
  return panel?.councilNotices ?? []
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the council hearing notices on the map amendment', () => {
  it('lists the council hearing notices and shows a recorded proof', async () => {
    const council = await scheduleLegislativeHearing(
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
    if (!council.ok) throw new Error(JSON.stringify(council.error))
    const sign = await applicationDocument(handle.db, app, 'Sign photo')
    const [listed] = await councilNotices()
    expect(listed).toMatchObject({
      legislativeHearingId: council.value.legislativeHearingId,
      title: 'Notices for the council hearing on May 6, 2027',
      scheduled: true,
    })
    expect(listed?.work.proofMethods).toContain('sign_posting')
    expect(listed?.work.proofMethodLabels).toEqual({
      certificate_of_mailing: 'Certificate of mailing signed by the commission secretary',
    })
    expect(listed?.work.documentChoices.map((c) => c.id)).toContain(sign)
    const status = await noticeStatus(handle.db, council.value.noticeSetId, signal)
    const proved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: status.items.filter((i) => i.requirementKey === POSTING).map((i) => i.itemId),
        method: 'sign_posting',
        reference: null,
        effectiveOn: d('2027-04-20'),
        documentId: sign,
      },
      signal,
      at('2027-04-20'),
    )
    expect(proved.ok).toBe(true)
    const [after] = await councilNotices()
    expect(after?.work.checklist.filter((i) => i.proof !== null)).toHaveLength(1)
  })

  it('labels a recorded certificate of mailing with the mailed notice rule wording', async () => {
    const council = await scheduleLegislativeHearing(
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
    if (!council.ok) throw new Error(JSON.stringify(council.error))
    const certificate = await applicationDocument(handle.db, app, 'Certificate of mailing')
    const status = await noticeStatus(handle.db, council.value.noticeSetId, signal)
    const proved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: status.items
          .filter((i) => i.requirementKey === 'xx.ma.notice.council_mail')
          .map((i) => i.itemId),
        method: 'certificate_of_mailing',
        reference: null,
        effectiveOn: d('2027-04-20'),
        documentId: certificate,
      },
      signal,
      at('2027-04-20'),
    )
    expect(proved.ok).toBe(true)
    const [listed] = await councilNotices()
    expect(listed?.work.checklist.flatMap((i) => i.proof?.method ?? [])).toEqual([
      'Certificate of mailing signed by the commission secretary',
    ])
  })

  it('lists no notices before a council hearing is set', async () =>
    expect(await councilNotices()).toEqual([]))
})
