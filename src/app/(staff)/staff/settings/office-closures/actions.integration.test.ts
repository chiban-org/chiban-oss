import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { DEMO_REFUSAL } from '@/features/demo/demoCopy'
import { refuseField } from '@/server/formInput'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedParcelWorld, staffActor } from '@/test/parcels'

interface MockState {
  db: unknown
  actor: unknown
  demo: boolean
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null, demo: false }))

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
vi.mock('@/features/demo/demoMode', async (original) => ({
  ...(await original<typeof import('@/features/demo/demoMode')>()),
  isDemoMode: () => state.demo,
}))

const actions = await import('@/app/(staff)/staff/settings/office-closures/actions')

const FORBIDDEN = 'You do not have permission to do this.'
let handle: TestDb
let admin: Actor
let staff: Actor

beforeAll(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  staff = await staffActor(handle.db, 'staff')
})
afterAll(async () => {
  await handle.drop()
})
beforeEach(() => {
  state.actor = admin
  state.demo = false
})

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  f.set('csrf_token', 'tok')
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

describe('office closure actions', () => {
  it('adds a closure and says how many deadlines moved', async () => {
    expect(
      await actions.addClosureAction(form({ closedOn: '2027-12-08', reason: 'Snow' })),
    ).toEqual({ ok: true, message: 'Closed on December 8, 2027, and moved 0 deadlines later.' })
  })

  it('names the date field when the office is already closed that day', async () => {
    const result = await actions.addClosureAction(form({ closedOn: '2027-11-25', reason: 'Snow' }))
    expect(result.ok).toBe(false)
    expect(!result.ok && result.fieldErrors?.closedOn).toBe(
      'The office is already closed that day.',
    )
  })

  it('asks for a reason', async () => {
    const result = await actions.addClosureAction(form({ closedOn: '2027-12-09', reason: ' ' }))
    expect(result).toEqual(refuseField('reason', 'Enter a reason.'))
  })

  it('removes a closure by id and refuses an unknown one', async () => {
    await actions.addClosureAction(form({ closedOn: '2027-12-13', reason: 'Water main' }))
    const [row] = (await handle.db.select().from(officeClosures)).filter(
      (r) => r.closedOn === '2027-12-13',
    )
    if (row === undefined) throw new Error('the closure was not stored')
    expect(await actions.removeClosureAction(form({ closureId: row.id }))).toEqual({
      ok: true,
      message: 'Removed the closure.',
    })
    const again = await actions.removeClosureAction(form({ closureId: row.id }))
    expect(again).toEqual({ ok: false, error: 'That closure has already been removed.' })
  })

  it('refuses everyone without config.edit', async () => {
    state.actor = staff
    expect(
      await actions.addClosureAction(form({ closedOn: '2027-12-14', reason: 'Snow' })),
    ).toEqual({
      ok: false,
      error: FORBIDDEN,
    })
    expect(
      await actions.removeClosureAction(
        form({ closureId: '00000000-0000-4000-8000-000000000000' }),
      ),
    ).toEqual({ ok: false, error: FORBIDDEN })
    expect(
      await actions.setHolidayObservedAction(form({ holidayKey: 'lantern_day', observed: 'on' })),
    ).toEqual({ ok: false, error: FORBIDDEN })
  })

  it('refuses a holiday the pack does not let the office observe', async () => {
    const result = await actions.setHolidayObservedAction(
      form({ holidayKey: 'christmas', observed: 'on' }),
    )
    expect(result).toEqual(
      refuseField('holidayKey', 'The office does not choose whether to close on that holiday.'),
    )
  })

  it('locks all three actions in the demo', async () => {
    state.demo = true
    const refused = { ok: false, error: DEMO_REFUSAL }
    expect(
      await actions.addClosureAction(form({ closedOn: '2027-12-15', reason: 'Snow' })),
    ).toEqual(refused)
    expect(
      await actions.removeClosureAction(
        form({ closureId: '00000000-0000-4000-8000-000000000000' }),
      ),
    ).toEqual(refused)
    expect(
      await actions.setHolidayObservedAction(form({ holidayKey: 'lantern_day', observed: 'on' })),
    ).toEqual(refused)
  })
})
