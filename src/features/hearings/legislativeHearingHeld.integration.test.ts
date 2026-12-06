import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { legislativeHearings } from '@/db/schema'
import {
  markLegislativeHearingHeld,
  scheduleLegislativeHearing,
} from '@/features/hearings/legislativeHearings'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { attestSignContinuity } from '@/features/notices/signContinuity'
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
    { applicationId: app, hearingOn: d('2027-05-06'), startsAtMinute: 1110, location: 'Chamber' },
    signal,
  )
  if (!made.ok) throw new Error(JSON.stringify(made.error))
  council = made.value
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function held(heldOn: string) {
  return markLegislativeHearingHeld(
    handle.db,
    world.staff,
    { legislativeHearingId: council.legislativeHearingId, heldOn: d(heldOn) },
    signal,
    at('2027-05-20'),
  )
}

async function councilSignProof(): Promise<string> {
  const status = await noticeStatus(handle.db, council.noticeSetId, signal)
  const proved = await recordProof(
    handle.db,
    world.staff,
    {
      itemIds: status.items
        .filter((i) => i.requirementKey === 'xx.ma.notice.council_posting')
        .map((i) => i.itemId),
      method: 'sign_posting',
      reference: null,
      effectiveOn: d('2027-04-20'),
      documentId: await applicationDocument(handle.db, app, 'Sign photo'),
    },
    signal,
    at('2027-04-20'),
  )
  if (!proved.ok) throw new Error(JSON.stringify(proved.error))
  return proved.value.proofIds[0] ?? ''
}

function attest(proofId: string, attestedOn: string) {
  return attestSignContinuity(
    handle.db,
    world.staff,
    { proofId, attestedOn: d(attestedOn) },
    signal,
    at('2027-05-20'),
  )
}

describe('recording a council hearing as held', () => {
  it('records the council hearing as held', async () => {
    expect((await held('2027-05-06')).ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(legislativeHearings)
      .where(eq(legislativeHearings.id, council.legislativeHearingId))
    expect(row).toMatchObject({ status: 'held', heldOn: '2027-05-06' })
  })

  it('refuses a held date other than the scheduled date and leaves the hearing scheduled', async () => {
    expect(await held('2027-05-13')).toEqual({ ok: false, error: 'held_on_other_date' })
    const [row] = await handle.db
      .select()
      .from(legislativeHearings)
      .where(eq(legislativeHearings.id, council.legislativeHearingId))
    expect(row).toMatchObject({ status: 'scheduled', heldOn: null })
  })

  it('asks for the council hearing to be held before the sign continuity is attested', async () => {
    const proofId = await councilSignProof()
    expect(await attest(proofId, '2027-05-06')).toEqual({ ok: false, error: 'hearing_not_held' })
  })

  it('accepts the sign continuity on the day the council hearing was held', async () => {
    const proofId = await councilSignProof()
    expect((await held('2027-05-06')).ok).toBe(true)
    expect(await attest(proofId, '2027-05-05')).toEqual({ ok: false, error: 'before_hearing' })
    expect((await attest(proofId, '2027-05-06')).ok).toBe(true)
  })
})
