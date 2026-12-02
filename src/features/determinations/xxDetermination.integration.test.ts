import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { recordDetermination } from '@/features/determinations/record'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { xxWetlandPack } from '@/test/packs/xx/wetland'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const WETLAND_NOTICE_KEY = 'xx.zba.notice.wetland'
const WETLAND_DETERMINATION_KEY = 'xx.wetland_buffer'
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

async function variance() {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await issueListWithRecipients(handle.db, world, id, [
    recipient(1),
    recipient(2, ['water_office']),
  ])
  return id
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

describe('the fictional wetland buffer determination', () => {
  it('derives no notices while the determination is unanswered', async () => {
    expect(await derivedKeys(await variance())).toEqual({
      ok: false,
      error: 'determination_missing',
    })
  })

  it('derives no wetland notice after an outside answer', async () => {
    const id = await variance()
    await record(id, 'outside')
    const keys = await derivedKeys(id)
    expect(keys).toContain('xx.zba.notice.mail')
    expect(keys).not.toContain(WETLAND_NOTICE_KEY)
  })

  it('derives the wetland notice after an inside answer', async () => {
    const id = await variance()
    await record(id, 'inside')
    expect(await derivedKeys(id)).toContain(WETLAND_NOTICE_KEY)
    const [item] = await handle.db.query.noticeItems.findMany({
      where: (i, { eq }) => eq(i.requirementKey, WETLAND_NOTICE_KEY),
    })
    expect(item?.roles).toEqual(['water_office'])
  })
})
