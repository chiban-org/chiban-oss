import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { proofDocument } from '@/test/noticeFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { deriveHearingNotices, drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const NOW = new Date('2027-04-10T16:00:00Z')
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_PACK,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  await handle.drop()
})

describe('an additional proof on a notice with no window', () => {
  it('is refused so the proof is recorded as a correction', async () => {
    const applicationId = await submitXxVariance(handle.db, world)
    expect((await drawAndIssueList(handle.db, world, applicationId)).ok).toBe(true)
    const items = await deriveHearingNotices(handle.db, applicationId)
    if (!Array.isArray(items)) throw new Error(items.error)
    const setId = items[0]?.setId ?? ''
    const proved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: items.map((i) => i.id),
        method: 'certificate_of_mailing',
        reference: null,
        effectiveOn: '2027-04-01' as CivilDate,
        documentId: await proofDocument(handle.db, world, applicationId),
        additional: true,
      },
      signal,
      NOW,
    )
    expect(proved).toEqual(err('additional_needs_window'))
    const status = await noticeStatus(handle.db, setId, signal)
    expect(status.items.every((i) => i.proof === null)).toBe(true)
  })
})
