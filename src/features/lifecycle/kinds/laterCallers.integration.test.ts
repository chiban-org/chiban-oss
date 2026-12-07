import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, counterIntakes, projectParties } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { getPublished } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  filedCase,
  issuedPermit,
  playTo,
  publishReviewlessPermit,
  publishVariant,
  REVIEWLESS_WORKFLOW,
} from '@/test/laterCallerFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const COUNTER_TYPE = 'CT'
const REVIEWED_TYPE = 'RT'
const APPEAL_TYPE = 'AT'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await publishReviewlessPermit(handle.db, world)
  const base = (await getPublished(handle.db, 'application_type', 'REV', signal))
    ?.body as ApplicationTypeBody
  await publishVariant(handle.db, world, COUNTER_TYPE, {
    classification: 'xx.trade_permit',
    bindings: [],
    workflow: { ...REVIEWLESS_WORKFLOW, switches: { 'xx.direct_issue': true } },
  })
  await publishVariant(handle.db, world, REVIEWED_TYPE, {
    classification: 'xx.trade_permit',
    bindings: [],
    workflow: { ...REVIEWLESS_WORKFLOW, switches: { 'xx.direct_issue': false } },
  })
  await publishVariant(handle.db, world, APPEAL_TYPE, {
    bindings: [...base.bindings, 'xx.appeal.suspension'],
  })
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

async function lastMove(target: CaseRef) {
  return (await caseTransitionsFor(handle.db, target)).at(-1)
}

async function quickIssueAction(typeKey: string, day: string) {
  const { quickIssueAction: action } = await import('@/app/(staff)/staff/counter/actions')
  return await postAction(
    handle.db,
    world.staff,
    action as never,
    {
      parcelId: world.parcelId,
      typeKey,
      contractorName: 'Pat Contractor',
      method: 'cash',
      tendered: '1',
      'value.classification': 'residential',
    },
    at(day),
  )
}

async function staffTransitionAction(target: CaseRef, to: string) {
  const { transitionAction } = await import(
    '@/app/(staff)/staff/applications/[applicationId]/actions'
  )
  const row = await rowOf(target)
  return await postAction(
    handle.db,
    world.staff,
    transitionAction,
    {
      applicationId: target.id,
      to,
      expectedRowVersion: String(row?.rowVersion ?? 0),
    },
    at('2027-04-20'),
  )
}

describe('later callers on a pinned case', () => {
  it('issues at the counter only when the type switches it on', async () => {
    const q = await quickIssueAction(COUNTER_TYPE, '2027-03-01')
    expect(q).toMatchObject({ ok: true })
    expect(await quickIssueAction(REVIEWED_TYPE, '2027-03-01')).toMatchObject({ ok: false })
  })

  it('discards an unfinished counter application', async () => {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'draft' },
      at('2027-03-01'),
      'REV',
    )
    const [row] = await handle.db
      .select({ projectId: applications.projectId })
      .from(applications)
      .where(eq(applications.id, made.applicationId))
    const [party] = await handle.db
      .select({ id: projectParties.id })
      .from(projectParties)
      .where(eq(projectParties.projectId, row?.projectId ?? ''))
    await handle.db.insert(counterIntakes).values({
      applicationId: made.applicationId,
      applicantPartyId: party?.id ?? '',
      takenBy: world.staff.userId,
    })
    const { discardIntakeAction } = await import('@/app/(staff)/staff/counter/intakeActions')
    expect(
      await postAction(
        handle.db,
        world.staff,
        discardIntakeAction,
        { applicationId: made.applicationId },
        at('2027-03-02'),
      ),
    ).toMatchObject({ ok: true })
    expect(await rowOf({ kind: 'application', id: made.applicationId })).toMatchObject({
      state: 'withdrawn',
    })
  })

  it('lets the applicant withdraw from the portal form', async () => {
    const submitted = await filedCase(handle.db, world, 'REV')
    const { withdrawApplicationAction } = await import(
      '@/app/(public)/portal/applications/[applicationId]/endingActions'
    )
    const row = await rowOf(submitted)
    expect(
      await postAction(
        handle.db,
        world.applicant,
        withdrawApplicationAction,
        {
          applicationId: submitted.id,
          expectedRowVersion: String(row?.rowVersion ?? 0),
        },
        at('2027-03-05'),
      ),
    ).toMatchObject({ ok: true })
    expect(await lastMove(submitted)).toMatchObject({ transitionKey: 'withdraw_by_applicant' })
  })

  it('records a staff move on a pinned case through the old staff action', async () => {
    const decided = await filedCase(handle.db, world, 'REV')
    await playTo(handle.db, world, decided, ['complete', 'decide'])
    expect(await staffTransitionAction(decided, 'issued')).toMatchObject({ ok: true })
    expect(await rowOf(decided)).toMatchObject({ state: 'issued' })
  })

  it('closes a pinned permit through the old staff action', async () => {
    const permit = await issuedPermit(handle.db, world)
    const cl = await staffTransitionAction(permit, 'closed')
    expect(cl).toMatchObject({ ok: true })
    expect(await lastMove(permit)).toMatchObject({ transitionKey: 'close' })
  })
})
