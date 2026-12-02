import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadApplicationContext } from '@/features/applications/context'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { earliestNoticeDue } from '@/features/notices/noticeDue'
import {
  type BoardWorld,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient, recordDesProximity } from '@/test/noticeFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function earliestFor(applicationId: string, hearing: string) {
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  if (app === null) throw new Error('no application')
  const due = await earliestNoticeDue(handle.db, app, signal)
  return due(d(hearing))
}

describe('determination flags', () => {
  it('refuses before-hearing notices until the regional impact answer is recorded', async () => {
    const id = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    await recordDesProximity(handle.db, world, id, 'not_within')
    await issueListWithRecipients(handle.db, world, id, [recipient(1)])
    const derived = await handle.db.transaction((tx) =>
      deriveNoticeItems(
        tx,
        {
          subjectKind: 'hearing',
          subjectId: randomUUID(),
          applicationId: id,
          anchorDate: d('2027-04-14'),
          stage: 'before_hearing',
        },
        signal,
      ),
    )
    expect(derived).toEqual({ ok: false, error: 'determination_missing' })
  })

  it('treats a missing answer as satisfied when finding the earliest notice date', async () => {
    const bare = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    const answered = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    await recordNoRegionalImpact(handle.db, world, answered, 'yes')
    const withoutAnswers = await earliestFor(bare, '2027-04-14')
    expect(withoutAnswers).toBe('2027-03-31')
    expect(await earliestFor(answered, '2027-04-14')).toBe(withoutAnswers)
  })
})
