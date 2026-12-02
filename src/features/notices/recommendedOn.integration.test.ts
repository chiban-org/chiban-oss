import { randomUUID } from 'node:crypto'
import { NH_PACK } from '@packs/nh'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { noticeItems } from '@/db/schema'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type BoardWorld,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, proofDocument, recipient } from '@/test/noticeFixtures'
import { XX_RECOMMEND_EARLIER } from '@/test/packs/xx/recommendEarlier'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-04-13T16:00:00Z')
const recommending = {
  ...NH_PACK,
  counting: {
    ...NH_PACK.counting,
    beforeDirection: XX_RECOMMEND_EARLIER.counting.beforeDirection,
  },
}
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(recommending)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function deriveMail() {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await recordNoRegionalImpact(handle.db, world, id, 'no')
  await issueListWithRecipients(handle.db, world, id, [recipient(1)])
  const derived = await handle.db.transaction((tx) =>
    deriveNoticeItems(
      tx,
      {
        subjectKind: 'hearing',
        subjectId: randomUUID(),
        applicationId: id,
        anchorDate: d('2027-04-15'),
        stage: 'before_hearing',
      },
      signal,
    ),
  )
  if (!derived.ok) throw new Error(`derive failed: ${derived.error}`)
  const items = await handle.db
    .select()
    .from(noticeItems)
    .where(eq(noticeItems.setId, derived.value.setId))
  return {
    id,
    setId: derived.value.setId,
    mail: items.filter((i) => i.channel === 'verified_mail'),
  }
}

describe('a recommended day on a derived notice item', () => {
  it('stores the recommended day on the derived item and counts proof on the cutoff as on time', async () => {
    const { id, setId, mail } = await deriveMail()
    expect(mail[0]?.recommendedOn).toBe('2027-04-09')
    expect(mail[0]?.dueOn).toBe('2027-04-12')
    const proved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: mail.map((i) => i.id),
        method: 'certificate_of_mailing',
        reference: null,
        effectiveOn: d('2027-04-12'),
        documentId: await proofDocument(handle.db, world, id),
      },
      signal,
      NOW,
    )
    expect(proved.ok).toBe(true)
    const status = await noticeStatus(handle.db, setId, signal)
    const item = status.items.find((i) => i.channel === 'verified_mail')
    expect(item?.recommendedOn).toBe('2027-04-09')
    expect(item?.state).toBe('proved_on_time')
  })
})
