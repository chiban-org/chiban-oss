import { afterEach, describe, expect, it, vi } from 'vitest'
import { boards } from '@/db/schema'
import { publishNewVersion } from '@/features/config/publish'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { bindingInForce } from '@/features/slots/caseBindings'
import type { AuthoritySlotsBody } from '@/features/slots/slotSettings'
import { pinUnboundCases } from '@/features/slots/townBindings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import { XX_EXAMINED, XX_EXAMINER, XX_EXAMINER_SLOTS } from '@/test/packs/xx/slots'
import type { CivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const FILED_ON = '2027-03-01'

let handle: TestDb
let world: AppLifecycleWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function setUp(): Promise<string> {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_EXAMINER_SLOTS)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'SLOT',
    appTypeBody({
      key: 'SLOT',
      prefix: 'SLOT',
      classification: XX_EXAMINED,
      bindings: [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  const [row] = await handle.db
    .insert(boards)
    .values({
      kind: 'hearing_examiner',
      boardFunction: 'legislative',
      name: 'Hearing Examiner',
      shortName: 'Hearing Examiner',
    })
    .returning({ id: boards.id })
  return row?.id ?? ''
}

function authority(boardId: string): AuthoritySlotsBody {
  return {
    key: 'default',
    bindings: [
      {
        slot: XX_EXAMINER,
        area: null,
        boardId,
        legalEffect: 'final',
        bylaw: { title: 'Zoning Bylaw § 2.4', adoptedOn: '2027-01-15' as CivilDate },
      },
    ],
  }
}

describe('a filing while the town first publishes its authorities', () => {
  it('waits for the publication and binds the slot it publishes', async () => {
    const examiner = await setUp()
    const body = authority(examiner)
    const draft = (await makeApplication(handle.db, world, {}, at(FILED_ON), 'SLOT')).applicationId
    const publication = await holdOpen(handle.db, async (tx) => {
      const done = await publishNewVersion(
        tx,
        world.admin,
        { kind: 'authority_slots', key: 'default', body },
        'config.publish',
        signal,
      )
      if (done.ok) await pinUnboundCases(tx, body, '2027-02-01' as CivilDate)
    })
    const filing = fileApplication(handle.db, world, draft, FILED_ON)
    const waited = await blockedOrSettled(handle.db, filing)
    await publication.commit()
    await filing
    const target: CaseRef = { kind: 'application', id: draft }
    const bound = await bindingInForce(handle.db, target, XX_EXAMINER, '2027-04-20' as CivilDate)
    expect({ waited, boardId: bound?.boardId }).toEqual({ waited: 'blocked', boardId: examiner })
  })
})
