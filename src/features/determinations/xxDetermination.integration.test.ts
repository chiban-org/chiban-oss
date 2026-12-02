import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { setApplicantParcels } from '@/features/abutters/applicantParcels'
import { issueList } from '@/features/abutters/issue'
import { generateList } from '@/features/abutters/lists'
import { currentIssuedList } from '@/features/abutters/queries'
import { recordDetermination } from '@/features/determinations/record'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { setActivePackForTest } from '@/features/packs/registry'
import { importScenario } from '@/test/abutterWorld'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { LIST_NOW, publishProjectionSettings } from '@/test/listFixtures'
import { xxWetlandPack } from '@/test/packs/xx/wetland'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const WETLAND_NOTICE_KEY = 'xx.zba.notice.wetland'
const WETLAND_DETERMINATION_KEY = 'xx.wetland_buffer'
const WATER_OFFICE = { name: 'Fictional Water Office', mailingAddress: '3 Weir Road, Vellmora' }
const pack = xxWetlandPack()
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
  world = await setupBoardWorld(handle.db, { pack, classificationKey: 'xx.board_variance' })
})
afterEach(async () => {
  await handle.drop()
})

async function publishWaterOffice(contact: typeof WATER_OFFICE | null) {
  await saveAndPublish(handle.db, world.admin, 'regional_contacts', 'default', {
    key: 'default',
    commission: null,
    municipalities: [],
    agencies: contact === null ? {} : { water_office: contact },
  })
}

async function variance() {
  const ids = await importScenario(handle.db, world.staff)
  await publishProjectionSettings(handle.db, world)
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  const set = await setApplicantParcels(
    handle.db,
    world.staff,
    { applicationId: id, parcelIds: [ids.A ?? ''] },
    signal,
  )
  if (!set.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'applicant parcels failed')
  await handle.db
    .update(applications)
    .set({ values: { applicant_mailing_address: '12 Osprey Lane, Vellmora' } })
    .where(eq(applications.id, id))
  return id
}

async function drawAndIssue(applicationId: string) {
  const made = await generateList(handle.db, world.staff, { applicationId }, signal, LIST_NOW)
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'generate failed')
  return await issueList(handle.db, world.staff, { listId: made.value.listId }, signal, LIST_NOW)
}

async function issuedRecipients(applicationId: string) {
  const list = await currentIssuedList(handle.db, applicationId, signal)
  return (list?.snapshot.recipients ?? []).map((r) => ({ name: r.name, roles: r.roles }))
}

async function record(applicationId: string, answer: string) {
  const recorded = await recordDetermination(
    handle.db,
    world.staff,
    { applicationId, key: WETLAND_DETERMINATION_KEY, answer, reason: '', supplierKey: null },
    signal,
  )
  expect(recorded.ok).toBe(true)
}

async function derivedKeys(applicationId: string) {
  const derived = await handle.db.transaction((tx) =>
    deriveNoticeItems(
      tx,
      {
        subjectKind: 'hearing',
        subjectId: randomUUID(),
        applicationId,
        anchorDate: '2027-04-15' as CivilDate,
        stage: 'before_hearing',
      },
      signal,
    ),
  )
  if (!derived.ok) return derived
  const items = await handle.db.query.noticeItems.findMany({
    where: (i, { eq }) => eq(i.setId, derived.value.setId),
  })
  return items.map((i) => i.requirementKey)
}

const incompleteCodes = (issued: Awaited<ReturnType<typeof drawAndIssue>>) =>
  !issued.ok && typeof issued.error === 'object'
    ? issued.error.incomplete.map((i) => [i.code, i.role])
    : issued

describe('the fictional wetland buffer determination', () => {
  it('cannot issue the list while the determination is unanswered', async () => {
    await publishWaterOffice(WATER_OFFICE)
    const id = await variance()
    expect(incompleteCodes(await drawAndIssue(id))).toEqual([
      ['determination_missing', 'water_office'],
    ])
  })

  it('lists no water office and derives no wetland notice after an outside answer', async () => {
    await publishWaterOffice(WATER_OFFICE)
    const id = await variance()
    await record(id, 'outside')
    expect((await drawAndIssue(id)).ok).toBe(true)
    expect((await issuedRecipients(id)).map((r) => r.roles)).toEqual([['applicant']])
    const keys = await derivedKeys(id)
    expect(keys).toContain('xx.zba.notice.mail')
    expect(keys).not.toContain(WETLAND_NOTICE_KEY)
  })

  it('lists the water office and derives the wetland notice after an inside answer', async () => {
    await publishWaterOffice(WATER_OFFICE)
    const id = await variance()
    await record(id, 'inside')
    expect((await drawAndIssue(id)).ok).toBe(true)
    expect(await issuedRecipients(id)).toContainEqual({
      name: WATER_OFFICE.name,
      roles: ['water_office'],
    })
    expect(await derivedKeys(id)).toContain(WETLAND_NOTICE_KEY)
    const [item] = await handle.db.query.noticeItems.findMany({
      where: (i, { eq }) => eq(i.requirementKey, WETLAND_NOTICE_KEY),
    })
    expect(item?.roles).toEqual(['water_office'])
  })

  it('cannot issue the list after an inside answer while the water office has no address', async () => {
    await publishWaterOffice(null)
    const id = await variance()
    await record(id, 'inside')
    expect(incompleteCodes(await drawAndIssue(id))).toEqual([
      ['des_contact_missing', 'water_office'],
    ])
  })
})
