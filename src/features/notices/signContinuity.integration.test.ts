import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applicationParcels, parcels } from '@/db/schema'
import { activeBoards } from '@/features/boards/townBoards'
import { demoBoardSettings } from '@/features/demo/demoBoardNotices'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { methodAllowed } from '@/features/notices/proofMethods'
import { recordProof } from '@/features/notices/proofs'
import { attestSignContinuity } from '@/features/notices/signContinuity'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { proofDocument } from '@/test/noticeFixtures'
import { XX_SIGN_KEY, XX_SIGN_PUBLIC_KEY, xxSignNoticePack } from '@/test/packs/xx/signNotice'
import { drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const pack = xxSignNoticePack()
const HEARING = '2027-04-18' as CivilDate
const NOW = new Date('2027-04-20T16:00:00Z')
const BEFORE_HEARING = new Date('2027-04-10T16:00:00Z')
let handle: TestDb
let world: BoardWorld
let setId = ''
let applicationId = ''

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack, classificationKey: 'xx.board_variance' })
  applicationId = await submitXxVariance(handle.db, world)
  const [link] = await handle.db
    .select({ parcelId: applicationParcels.parcelId })
    .from(applicationParcels)
    .where(eq(applicationParcels.applicationId, applicationId))
  await handle.db
    .update(parcels)
    .set({ siteAddress: '14 Birch Lane' })
    .where(eq(parcels.id, link?.parcelId ?? ''))
  const settings = demoBoardSettings(await activeBoards(handle.db))
  await saveAndPublish(handle.db, world.admin, 'board_settings', 'default', {
    ...settings,
    abutters: {
      ...settings.abutters,
      projectionEnabled: true,
      layersConfirmedBy: 'Land Use Technician',
      layersConfirmedOn: '2027-02-01',
    },
    boards: settings.boards.map((b) => ({
      ...b,
      publicNotice: { ...b.publicNotice, posting: true, bulletinBoards: ['Town Hall'] },
    })),
  })
  expect((await drawAndIssueList(handle.db, world, applicationId)).ok).toBe(true)
  const made = await handle.db.transaction((tx) =>
    deriveNoticeItems(
      tx,
      {
        subjectKind: 'hearing',
        subjectId: randomUUID(),
        applicationId,
        anchorDate: HEARING,
        stage: 'before_hearing',
      },
      signal,
    ),
  )
  if (!made.ok) throw new Error(made.error)
  setId = made.value.setId
})
afterEach(async () => {
  await handle.drop()
})

async function items() {
  return (await noticeStatus(handle.db, setId, signal)).items
}

async function signItem() {
  const found = (await items()).find((i) => i.requirementKey === XX_SIGN_KEY)
  if (found === undefined) throw new Error('no sign item')
  return found
}

async function signProof(effectiveOn: string, now = NOW) {
  return await recordProof(
    handle.db,
    world.staff,
    {
      itemIds: [(await signItem()).itemId],
      method: 'sign_posting',
      reference: null,
      effectiveOn: effectiveOn as CivilDate,
      documentId: await proofDocument(handle.db, world, applicationId),
    },
    signal,
    now,
  )
}

async function itemContinuity() {
  return (await signItem()).continuity
}

async function attest(attestedOn: string) {
  const item = await signItem()
  return await attestSignContinuity(
    handle.db,
    world.staff,
    { proofId: item.proof?.proofId ?? randomUUID(), attestedOn: attestedOn as CivilDate },
    signal,
    NOW,
  )
}

describe('the on-property sign', () => {
  it('names the parcel address on the sign item and keeps it out of the town extras date', async () => {
    const all = await items()
    const sign = await signItem()
    const publication = all.find((i) => i.requirementKey === XX_SIGN_PUBLIC_KEY)
    const bulletin = all.find((i) => i.channel === 'bulletin_board')
    expect(bulletin).toBeDefined()
    expect(sign.recipientName).toBe('14 Birch Lane')
    expect(sign.channel).toBe('on_property_sign')
    expect(sign.dueOn).toBe('2027-04-04')
    expect(publication?.dueOn).toBe('2027-04-08')
    expect(bulletin?.dueOn).toBe(publication?.dueOn)
  })

  it('accepts sign posting proof, then asks for continuity until attested on or after the hearing', async () => {
    expect(await itemContinuity()).toBe('not_required')
    expect((await signProof('2027-04-04')).ok).toBe(true)
    expect(await itemContinuity()).toBe('awaiting')
    expect(await attest('2027-04-17')).toEqual(err('before_hearing'))
    expect(await attest('2027-04-18')).toEqual(ok(undefined))
    expect(await itemContinuity()).toBe('attested')
    expect((await signItem()).proof?.continuityAttestedOn).toBe('2027-04-18')
  })

  it('does not gate proper notice on the attestation', async () => {
    expect((await signProof('2027-04-04')).ok).toBe(true)
    expect((await signItem()).state).toBe('proved_on_time')
    expect(await itemContinuity()).toBe('awaiting')
    const mail = (await items()).filter((i) => i.channel === 'verified_mail')
    expect(mail.length).toBeGreaterThan(0)
  })

  it('keeps the notice properly noticed with an awaiting sign once everything else is proved', async () => {
    const all = await items()
    for (const item of all.filter((i) => i.channel !== 'on_property_sign')) {
      const method = item.channel === 'verified_mail' ? 'certificate_of_mailing' : 'posting'
      const proved = await recordProof(
        handle.db,
        world.staff,
        {
          itemIds: [item.itemId],
          method,
          reference: null,
          effectiveOn: '2027-04-01' as CivilDate,
          documentId: await proofDocument(handle.db, world, applicationId),
        },
        signal,
        NOW,
      )
      expect(proved.ok).toBe(true)
    }
    expect((await signProof('2027-04-04')).ok).toBe(true)
    const status = await noticeStatus(handle.db, setId, signal)
    expect(await itemContinuity()).toBe('awaiting')
    expect(status.properlyNoticed).toBe(true)
  })

  it('refuses attesting an already attested proof with a typed result', async () => {
    expect((await signProof('2027-04-04')).ok).toBe(true)
    expect(await attest('2027-04-18')).toEqual(ok(undefined))
    expect(await attest('2027-04-19')).toEqual(err('already_attested'))
    expect((await signItem()).proof?.continuityAttestedOn).toBe('2027-04-18')
  })

  it('starts a superseding proof as awaiting again', async () => {
    expect((await signProof('2027-04-04')).ok).toBe(true)
    expect(await attest('2027-04-18')).toEqual(ok(undefined))
    expect((await signProof('2027-04-03')).ok).toBe(true)
    expect(await itemContinuity()).toBe('awaiting')
  })

  it('refuses an attestation in the future, on a superseded proof and on a proof that is not a sign', async () => {
    expect((await signProof('2027-04-04', BEFORE_HEARING)).ok).toBe(true)
    const first = (await signItem()).proof?.proofId ?? ''
    const future = await attestSignContinuity(
      handle.db,
      world.staff,
      { proofId: first, attestedOn: '2027-04-25' as CivilDate },
      signal,
      NOW,
    )
    expect(future).toEqual(err('future_date'))
    expect((await signProof('2027-04-03')).ok).toBe(true)
    const stale = await attestSignContinuity(
      handle.db,
      world.staff,
      { proofId: first, attestedOn: '2027-04-18' as CivilDate },
      signal,
      NOW,
    )
    expect(stale).toEqual(err('superseded'))
    const mailItem = (await items()).find((i) => i.channel === 'verified_mail')
    expect(mailItem).toBeDefined()
    const mailProved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: [mailItem?.itemId ?? ''],
        method: 'certificate_of_mailing',
        reference: null,
        effectiveOn: '2027-04-01' as CivilDate,
        documentId: await proofDocument(handle.db, world, applicationId),
      },
      signal,
      NOW,
    )
    expect(mailProved.ok).toBe(true)
    const notSign = await attestSignContinuity(
      handle.db,
      world.staff,
      {
        proofId: (await items()).find((i) => i.channel === 'verified_mail')?.proof?.proofId ?? '',
        attestedOn: '2027-04-18' as CivilDate,
      },
      signal,
      NOW,
    )
    expect(notSign).toEqual(err('not_a_sign_proof'))
  })

  it('refuses a posting method on a sign and sign posting on a mailing', () => {
    expect(methodAllowed('on_property_sign', 'posting')).toBe(false)
    expect(methodAllowed('on_property_sign', 'sign_posting')).toBe(true)
    expect(methodAllowed('first_class_mail', 'sign_posting')).toBe(false)
  })
})
