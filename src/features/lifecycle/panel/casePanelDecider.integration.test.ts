import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { recommendedUnderRegime, requestForm } from '@/test/casePanelFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { at } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

interface MockState {
  db: unknown
  actor: unknown
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === 'chiban_csrf' ? { value: 'tok' } : undefined),
    }),
  headers: () =>
    Promise.resolve(
      new Headers({
        origin: 'https://alderpond.example',
        host: 'alderpond.example',
        'sec-fetch-site': 'same-origin',
      }),
    ),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))

const { recordMoveAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/caseMoveActions'
)

let handle: TestDb
let world: MapAmendmentWorld

async function requestReview(applicationId: string, requestedBy: string) {
  state.actor = world.staff
  const row = await loadCaseRow(handle.db, { kind: 'application', id: applicationId })
  const data = new FormData()
  data.set('csrf_token', 'tok')
  data.set('applicationId', applicationId)
  data.set('transitionKey', 'request_review')
  data.set('expectedRowVersion', String(row?.rowVersion))
  data.set('values', JSON.stringify({ ...requestForm('2027-05-20'), requested_by: requestedBy }))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at('2027-05-20'))
  try {
    return await recordMoveAction(data)
  } finally {
    vi.useRealTimers()
  }
}

async function decidedByOf(applicationId: string) {
  const [row] = await handle.db
    .select({ decidedBy: caseTransitions.decidedBy })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseId, applicationId),
        eq(caseTransitions.transitionKey, 'request_review'),
      ),
    )
  return row?.decidedBy
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('who decides a review request recorded in the panel', () => {
  it('records a person for an aggrieved requester', async () => {
    const app = await recommendedUnderRegime(handle.db, world)
    expect(await requestReview(app, 'aggrieved_person')).toMatchObject({ ok: true })
    expect(await decidedByOf(app)).toMatchObject({ kind: 'person' })
  })

  it('records the legislative body for its own requester', async () => {
    const app = await recommendedUnderRegime(handle.db, world)
    expect(await requestReview(app, 'legislative_body')).toMatchObject({ ok: true })
    expect(await decidedByOf(app)).toMatchObject({ kind: 'body' })
  })
})
