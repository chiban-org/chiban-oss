import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { appTypeBody } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_OPTIONAL_CLASSIFICATION_KEY,
  XX_OPTIONAL_STATES,
  XX_OPTIONAL_TYPE_KEY,
} from '@/test/packs/xx/optionalStateLifecycle'
import { postAction } from '@/test/panelForm'

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const settings = await import('@/app/(staff)/staff/settings/actions')
const caseActions = await import('@/app/(staff)/staff/applications/[applicationId]/actions')

const NOW = new Date('2027-03-01T15:00:00Z')
const DESK_CHECK = { state: 'staff_review', key: 'desk_check', label: 'Desk check' }

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_OPTIONAL_STATES)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publish(substeps: { state: string; key: string; label: string }[]) {
  const body = appTypeBody({
    key: XX_OPTIONAL_TYPE_KEY,
    prefix: 'OPT',
    classification: XX_OPTIONAL_CLASSIFICATION_KEY,
    bindings: [],
    workflow: { allowsDirectIssue: false, substeps, closesOn: 'staff_closes' },
  })
  return await postAction(
    handle.db,
    world.admin,
    settings.publishAction,
    { kind: 'application_type', key: XX_OPTIONAL_TYPE_KEY, body: JSON.stringify(body) },
    NOW,
  )
}

describe('substeps of a pack state', () => {
  it('lets the clerk choose a substep published under the pack state the case is in', async () => {
    expect((await publish([DESK_CHECK])).ok).toBe(true)
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'staff_review' },
      NOW,
      XX_OPTIONAL_TYPE_KEY,
    )
    const chosen = await postAction(
      handle.db,
      world.admin,
      caseActions.setSubstepAction,
      { applicationId: made.applicationId, substep: 'desk_check', expectedRowVersion: '1' },
      NOW,
    )
    expect(chosen).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ substep: applications.substep })
      .from(applications)
      .where(eq(applications.id, made.applicationId))
    expect(row?.substep).toBe('desk_check')
  })

  it('refuses a substep under a core state key the lifecycle does not declare', async () => {
    const published = await publish([{ state: 'issued', key: 'archive', label: 'Archive' }])
    expect(published).toMatchObject({ ok: false })
  })
})
