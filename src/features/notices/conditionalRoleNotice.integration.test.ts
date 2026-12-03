import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { xxConditionalOwnerPack } from '@/test/packs/xx/conditionalOwner'
import { deriveHearingNotices, drawAndIssueList, submitXxVariance } from '@/test/xxVarianceList'

const signal = new AbortController().signal
const pack = xxConditionalOwnerPack()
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

async function mailRoles(applicationId: string) {
  const items = await deriveHearingNotices(handle.db, applicationId)
  if (!Array.isArray(items)) return items
  return items.filter((i) => i.requirementKey === 'xx.zba.notice.mail').map((i) => i.roles)
}

describe('a notice to a role the classification makes conditional', () => {
  it('needs the determination before the notice is derived', async () => {
    const id = await submitXxVariance(handle.db, world)
    expect((await drawAndIssueList(handle.db, world, id)).ok).toBe(true)
    expect(await mailRoles(id)).toEqual({ ok: false, error: 'determination_missing' })
  })

  it('derives the notice to the owners after a satisfying answer', async () => {
    const id = await submitXxVariance(handle.db, world)
    const recorded = await recordDetermination(
      handle.db,
      world.staff,
      {
        applicationId: id,
        key: 'xx.wetland_buffer',
        answer: 'inside',
        reason: '',
        supplierKey: null,
      },
      signal,
    )
    expect(recorded.ok).toBe(true)
    expect((await drawAndIssueList(handle.db, world, id)).ok).toBe(true)
    const roles = await mailRoles(id)
    expect(roles).toContainEqual(['applicant'])
    expect(roles).toContainEqual(['abutter_owner'])
  })

  it('refuses notice from a list issued before the answer made the owners required', async () => {
    const id = await submitXxVariance(handle.db, world)
    expect((await drawAndIssueList(handle.db, world, id)).ok).toBe(true)
    const recorded = await recordDetermination(
      handle.db,
      world.staff,
      {
        applicationId: id,
        key: 'xx.wetland_buffer',
        answer: 'inside',
        reason: '',
        supplierKey: null,
      },
      signal,
    )
    expect(recorded.ok).toBe(true)
    expect(await mailRoles(id)).toEqual({ ok: false, error: 'list_missing_required_recipient' })
  })
})
