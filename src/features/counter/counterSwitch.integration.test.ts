import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import { listCounterTypes } from '@/features/counter/directIssueTypes'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  publishReviewlessPermit,
  publishVariant,
  REVIEWLESS_WORKFLOW,
} from '@/test/laterCallerFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { XX_DIRECT_ISSUE_SWITCH } from '@/test/packs/xx/permitLifecycle'
import { postAction } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const SWITCHED_ON = 'SW'
const FLAG_ONLY = 'FL'

let handle: TestDb
let world: AppLifecycleWorld

beforeAll(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await publishReviewlessPermit(handle.db, world)
  await publishVariant(handle.db, world, SWITCHED_ON, {
    classification: 'xx.trade_permit',
    bindings: [],
    workflow: { ...REVIEWLESS_WORKFLOW, switches: { [XX_DIRECT_ISSUE_SWITCH]: true } },
  })
  await publishVariant(handle.db, world, FLAG_ONLY, {
    classification: 'xx.trade_permit',
    bindings: [],
    workflow: {
      ...REVIEWLESS_WORKFLOW,
      allowsDirectIssue: true,
      switches: { [XX_DIRECT_ISSUE_SWITCH]: false },
    },
  })
})

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function quickIssue(typeKey: string) {
  const { quickIssueAction } = await import('@/app/(staff)/staff/counter/actions')
  return await postAction(
    handle.db,
    world.staff,
    quickIssueAction as never,
    {
      parcelId: world.parcelId,
      typeKey,
      contractorName: 'Pat Contractor',
      method: 'cash',
      tendered: '1',
      'value.classification': 'residential',
    },
    at('2027-03-01'),
  )
}

describe('the counter reads the published issue switch', () => {
  it('lists a type whose switch is on and one whose switch is off where they belong', async () => {
    const types = await listCounterTypes(handle.db, signal, world.staff)
    expect(types.issueToday.map((t) => t.key)).toContain(SWITCHED_ON)
    expect(types.issueToday.map((t) => t.key)).not.toContain(FLAG_ONLY)
    expect(types.takeForReview.map((t) => t.key)).toContain(FLAG_ONLY)
  })

  it('issues a type whose switch is on although its old flag is off', async () => {
    const sent = await quickIssue(SWITCHED_ON)
    expect(sent).toMatchObject({ ok: true })
    const rows = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.applicationTypeKey, SWITCHED_ON))
    expect(rows.map((r) => r.state)).toContain('issued')
  })

  it('refuses a type whose switch is off although its old flag is on', async () => {
    expect(await quickIssue(FLAG_ONLY)).toMatchObject({ ok: false })
  })
})
