import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

interface MockState {
  db: unknown
  csrfCookie: string | null
  actor: unknown
}

const state = vi.hoisted((): MockState => ({ db: null, csrfCookie: 'tok', actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === 'chiban_csrf' && state.csrfCookie !== null
          ? { value: state.csrfCookie }
          : undefined,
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

const actions = {
  ...(await import('@/app/(staff)/staff/applications/[applicationId]/actions')),
  ...(await import('@/app/(staff)/staff/applications/[applicationId]/clockFeeActions')),
  ...(await import('@/app/(staff)/staff/applications/[applicationId]/buildingActions')),
}

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupPermitWorld(handle.db, { starters: ['nh.starter.electrical'] })
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(() => {
  state.csrfCookie = 'tok'
})

function form(fields: Record<string, string>, token: string | null = 'tok'): FormData {
  const f = new FormData()
  if (token !== null) f.set('csrf_token', token)
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

describe('application building actions', () => {
  it('clock adjustments are refused where the rule forbids them, and an administrator records a statutory exception', async () => {
    const app = await makeApplication(handle.db, world, {
      state: 'under_review',
      facts: { classification: 'residential', dwellingUnits: 1, afterTheFact: false },
    })
    await handle.db.transaction((tx) =>
      startClocksFor(
        tx,
        app.applicationId,
        'application_completed',
        '2027-03-01' as CivilDate,
        signal,
      ),
    )
    const [clock] = await handle.db
      .select()
      .from(clocks)
      .where(clocksOfApplication(app.applicationId))
    const input = {
      clockId: clock?.id ?? '',
      kind: 'extension',
      days: '10',
      reason: 'Applicant asked',
    }
    state.actor = world.staff
    expect(await actions.adjustClockAction(form(input))).toMatchObject({
      ok: false,
      error: expect.stringContaining('cannot be extended'),
    })
    state.actor = world.admin
    expect(
      await actions.adjustClockAction(
        form({
          ...input,
          kind: 'statutory_exception',
          citation: 'Court order',
          explanation: 'Stay',
        }),
      ),
    ).toMatchObject({ ok: true })
  })

  it('a regional notice by email is refused because it needs certified mail', async () => {
    const app = await makeApplication(handle.db, world)
    state.actor = world.staff
    expect(
      await actions.regionalImpactAction(
        form({
          applicationId: app.applicationId,
          determination: 'yes',
          determinedOn: '2026-06-01',
        }),
      ),
    ).toMatchObject({ ok: true })
    const notice = {
      applicationId: app.applicationId,
      recipientKind: 'regional_planning_commission',
      recipientName: 'Alder Pond RPC',
      mailedOn: '2026-06-04',
    }
    expect(await actions.regionalNoticeAction(form({ ...notice, method: 'email' }))).toMatchObject({
      ok: false,
      error: expect.stringContaining('certified mail'),
    })
  })
})
