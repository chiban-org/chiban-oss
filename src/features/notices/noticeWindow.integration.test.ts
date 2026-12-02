import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { proofDocument } from '@/test/noticeFixtures'
import { XX_NOTICE_WINDOW_KEY, xxNoticeWindowPack } from '@/test/packs/xx/noticeWindow'
import { drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const pack = xxNoticeWindowPack()
const HEARING = '2027-02-19' as CivilDate
const NOW = new Date('2027-03-01T16:00:00Z')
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

async function derived() {
  const applicationId = await submitXxVariance(handle.db, world)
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
  return { applicationId, setId: made.value.setId }
}

async function statusAfterProof(effectiveOn: CivilDate) {
  const { applicationId, setId } = await derived()
  const before = await noticeStatus(handle.db, setId, signal)
  const proved = await recordProof(
    handle.db,
    world.staff,
    {
      itemIds: before.items.map((i) => i.itemId),
      method: 'certificate_of_mailing',
      reference: null,
      effectiveOn,
      documentId: await proofDocument(handle.db, world, applicationId),
    },
    signal,
    NOW,
  )
  expect(proved.ok).toBe(true)
  return await noticeStatus(handle.db, setId, signal)
}

describe('the earliest day for notice proof', () => {
  it('derives the earliest day 21 days before the hearing and refuses a proper notice for early proof', async () => {
    const { setId } = await derived()
    const rows = await handle.db.query.noticeItems.findMany({
      where: (i, { eq }) => eq(i.setId, setId),
    })
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.requirementKey).toBe(XX_NOTICE_WINDOW_KEY)
      expect(row.earliestOn).toBe('2027-01-29')
    }
    const early = await statusAfterProof('2027-01-20' as CivilDate)
    expect(early.properlyNoticed).toBe(false)
    expect(early.items.every((i) => i.state === 'proved_too_early')).toBe(true)
  })

  it('accepts proof dated on the earliest day', async () => {
    const onTime = await statusAfterProof('2027-01-29' as CivilDate)
    expect(onTime.properlyNoticed).toBe(true)
    expect(onTime.items.every((i) => i.earliestOn === '2027-01-29')).toBe(true)
  })
})
