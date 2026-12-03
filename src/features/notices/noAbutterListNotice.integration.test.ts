import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { classificationKey: 'nh.zba_rehearing_motion' })
})
afterEach(async () => {
  await handle.drop()
})

describe('a classification with no abutter list that does not declare hearing notice without abutters', () => {
  it('still needs an issued list before a hearing notice set is derived', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    const derived = await handle.db.transaction((tx) =>
      deriveNoticeItems(
        tx,
        {
          subjectKind: 'hearing',
          subjectId: randomUUID(),
          applicationId: id,
          anchorDate: '2027-04-14' as CivilDate,
          stage: 'before_hearing',
        },
        signal,
      ),
    )
    expect(derived).toEqual({ ok: false, error: 'no_issued_list' })
  })
})
