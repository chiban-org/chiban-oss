import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, projectParties } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { listContractorProjects } from '@/features/contractors/dashboard'
import { applyLifecycleTransition } from '@/features/lifecycle/versions/applyLifecycleTransition'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { listWorkQueue } from '@/features/queue/workQueue'
import { findRecords } from '@/features/search/findRecords'
import { SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { type LifecycleWorld, makeSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS } from '@/test/packs/xx/lifecycle'
import { postAction } from '@/test/panelForm'

const signal = new AbortController().signal
const NOW = new Date('2027-03-04T16:00:00Z')

let handle: TestDb
let world: LifecycleWorld
let applicationId: string

const REVIEW_PROCESS_V2: StatePack = {
  ...XX_LIFECYCLE,
  manifest: {
    ...XX_LIFECYCLE.manifest,
    lifecycles: [
      ...(XX_LIFECYCLE.manifest.lifecycles ?? []),
      { ...XX_REVIEW_PROCESS, version: 2, lifecycleTransitions: [{ fromVersion: 1, states: {} }] },
    ],
  },
}
let number: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  const made = await makeSiteReview(handle.db, world)
  applicationId = made.applicationId
  const [row] = await handle.db
    .select({ number: applications.number, rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  number = row?.number ?? ''
  const { deleteDraftAction } = await import(
    '@/app/(public)/portal/applications/[applicationId]/endingActions'
  )
  const sent = await postAction(
    handle.db,
    world.applicant,
    deleteDraftAction,
    { applicationId, expectedRowVersion: String(row?.rowVersion ?? 0) },
    NOW,
  )
  expect(sent).toMatchObject({ ok: true })
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a draft discarded on a lifecycle that declares no withdrawn state', () => {
  it('is pinned to such a lifecycle', () =>
    expect(XX_REVIEW_PROCESS.states.map((s) => s.key)).not.toContain('withdrawn'))

  it('shows as withdrawn in staff search', async () => {
    const found = await findRecords(handle.db, world.staff, number, signal)
    const row = found.groups.flatMap((g) => g.rows).find((r) => r.key === applicationId)
    expect(row?.chip).toEqual({ status: 'neutral', label: 'Withdrawn' })
  })

  it('reads as a finished withdrawal on the staff page and in the Withdrawn queue', async () => {
    const view = await getStaffApplicationView(handle.db, world.staff, applicationId, NOW, signal)
    expect(view?.status).toMatchObject({
      label: 'Withdrawn',
      category: 'closed_other',
      terminal: true,
      entered: 'withdraw',
    })
    const queue = await listWorkQueue(
      handle.db,
      world.staff,
      { filters: { states: ['withdrawn'] }, limit: 50 },
      signal,
      NOW,
    )
    expect(queue.rows.map((r) => r.applicationId)).toEqual([applicationId])
  })

  it('moves to a new lifecycle version with the discarded draft kept withdrawn', async () => {
    setActivePackForTest(REVIEW_PROCESS_V2)
    const applied = await applyLifecycleTransition(
      handle.db,
      SYSTEM_ACTOR,
      {
        id: `${XX_REVIEW_PROCESS.key}:1-2`,
        lifecycleKey: XX_REVIEW_PROCESS.key,
        fromVersion: 1,
        toVersion: 2,
      },
      signal,
    )
    const [row] = await handle.db
      .select({
        state: applications.state,
        stateCategory: applications.stateCategory,
        version: applications.lifecycleVersion,
      })
      .from(applications)
      .where(eq(applications.id, applicationId))
    expect({ applied, row }).toEqual({
      applied: { ok: true, value: { affected: 1 } },
      row: { state: 'withdrawn', stateCategory: 'closed_other', version: 2 },
    })
  })

  it('lists the project on the contractor dashboard with the discarded draft', async () => {
    await handle.db.insert(projectParties).values({
      projectId: world.projectId,
      userId: world.applicant.userId,
      name: 'Contractor',
      role: 'contractor',
      addedBy: world.staff.userId,
    })
    const dashboard = await listContractorProjects(
      handle.db,
      world.applicant,
      { limit: 10 },
      signal,
      NOW,
    )
    expect(JSON.stringify(dashboard)).toContain(number)
  })
})
