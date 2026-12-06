import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, decisionNotices, documents } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VERSIONED, XX_VERSIONED_KEY } from '@/test/packs/xx/versionedLifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'
import { recordDecisionNotice } from './decisionNotice'

const signal = new AbortController().signal
const NOW = new Date('2027-04-21T16:00:00Z')

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function runnerCaseIn(state: string, stateCategory: StateCategory): Promise<string> {
  const id = (await makeApplication(handle.db, world)).applicationId
  await handle.db
    .update(applications)
    .set({ lifecycleKey: XX_VERSIONED_KEY, lifecycleVersion: 1, state, stateCategory })
    .where(eq(applications.id, id))
  setActivePackForTest(XX_VERSIONED)
  return id
}

async function noticeDocument(applicationId: string): Promise<string> {
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: applicationId,
      title: 'Notice of decision',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return doc?.id ?? ''
}

const record = async (applicationId: string) =>
  await recordDecisionNotice(
    handle.db,
    world.staff,
    {
      applicationId,
      documentId: await noticeDocument(applicationId),
      mailedOn: '2027-04-20' as CivilDate,
    },
    signal,
    NOW,
  )

describe('a decision notice on a runner case', () => {
  it('is refused while the case is still in review under a pack state name', async () => {
    const id = await runnerCaseIn('review', 'open')
    expect(await record(id)).toEqual(err('no_decision'))
    expect(
      await handle.db.select().from(decisionNotices).where(eq(decisionNotices.applicationId, id)),
    ).toEqual([])
  })

  it('is refused while the case is still at intake under a pack state name', async () => {
    const id = await runnerCaseIn('submitted', 'intake')
    expect(await record(id)).toEqual(err('no_decision'))
  })

  it('is recorded once the case is decided', async () => {
    const id = await runnerCaseIn('decided', 'closed_approved')
    expect(await record(id)).toMatchObject({ ok: true })
  })
})
