import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, certificationCase, filedPermit, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction } from '@/test/panelForm'

let handle: TestDb
let world: ByLawWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a certification with a decision date after today', () => {
  it('is refused beside the date decided and leaves the case under review', async () => {
    const late = await certificationCase(handle.db, world, '2027-05-19')
    const { certificationAction } = await import('@/app/(staff)/staff/boards/actions')
    const sent = await postAction(
      handle.db,
      world.staff,
      certificationAction,
      {
        applicationId: late.id,
        requestedOn: '2027-05-20',
        outcome: 'certified',
        decidedOn: '2027-06-10',
      },
      at('2027-05-26'),
    )
    expect(sent).toMatchObject({ ok: false, fieldErrors: { decidedOn: expect.any(String) } })
    const [row] = await handle.db.select().from(applications).where(eq(applications.id, late.id))
    expect(row).toMatchObject({ state: 'under_review' })
    expect(await caseTransitionsFor(handle.db, late)).toEqual([])
  })
})

describe('a certification on a case under review whose lifecycle has no request move', () => {
  it('is refused as before the deadline, as on core', async () => {
    const permit = await filedPermit(handle.db, world, '2027-03-02')
    const { certificationAction } = await import('@/app/(staff)/staff/boards/actions')
    const sent = await postAction(
      handle.db,
      world.staff,
      certificationAction,
      { applicationId: permit.id, requestedOn: '2027-03-10', outcome: 'certified' },
      at('2027-03-10'),
    )
    expect(sent).toEqual({
      ok: false,
      error: 'The board decision deadline has not passed on that date.',
    })
  })
})
