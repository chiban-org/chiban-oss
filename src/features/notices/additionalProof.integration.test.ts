import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { proofDocument } from '@/test/noticeFixtures'
import { xxNoticeWindowPack } from '@/test/packs/xx/noticeWindow'
import { drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const pack = xxNoticeWindowPack()
const HEARING = '2027-02-19' as CivilDate
const NOW = new Date('2027-03-01T16:00:00Z')
let handle: TestDb
let world: BoardWorld
let applicationId = ''
let setId = ''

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

async function prove(effectiveOn: string, additional: boolean) {
  const before = await noticeStatus(handle.db, setId, signal)
  return await recordProof(
    handle.db,
    world.staff,
    {
      itemIds: before.items.map((i) => i.itemId),
      method: 'certificate_of_mailing',
      reference: null,
      effectiveOn: effectiveOn as CivilDate,
      documentId: await proofDocument(handle.db, world, applicationId),
      additional,
    },
    signal,
    NOW,
  )
}

describe('a second proof inside a notice window', () => {
  it('keeps a qualifying first proof when the second is recorded as an additional notice', async () => {
    expect((await prove('2027-02-01', false)).ok).toBe(true)
    expect((await prove('2027-02-18', true)).ok).toBe(true)
    const status = await noticeStatus(handle.db, setId, signal)
    expect(status.items.length).toBeGreaterThan(0)
    expect(status.items.every((i) => i.state === 'proved_on_time')).toBe(true)
    expect(status.items.every((i) => i.proof?.effectiveOn === '2027-02-01')).toBe(true)
    expect(status.properlyNoticed).toBe(true)
  })

  it('lets a later proof stand alone as a correction when it is not marked additional', async () => {
    expect((await prove('2027-02-01', false)).ok).toBe(true)
    expect((await prove('2027-02-18', false)).ok).toBe(true)
    const status = await noticeStatus(handle.db, setId, signal)
    expect(status.items.every((i) => i.state === 'proved_late')).toBe(true)
  })

  it('shows one row per item when several proofs stay live', async () => {
    const count = (await noticeStatus(handle.db, setId, signal)).items.length
    expect((await prove('2027-02-01', false)).ok).toBe(true)
    expect((await prove('2027-02-03', true)).ok).toBe(true)
    expect((await prove('2027-02-18', true)).ok).toBe(true)
    expect((await noticeStatus(handle.db, setId, signal)).items.length).toBe(count)
  })
})
