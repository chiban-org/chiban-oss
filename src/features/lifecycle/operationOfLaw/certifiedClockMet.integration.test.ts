import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, certificationCase, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_REQUEST_KEY } from '@/test/packs/xx/operationOfLaw'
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

describe('the request clock after a certification deems a case approved', () => {
  it('ends met, as on core, not lapsed', async () => {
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
        decidedOn: '2027-05-25',
      },
      at('2027-05-26'),
    )
    expect(sent).toMatchObject({ ok: true })
    const rows = await handle.db
      .select({ status: clocks.status })
      .from(clocks)
      .where(and(eq(clocks.caseId, late.id), eq(clocks.ruleKey, XX_REQUEST_KEY)))
    expect(rows).toEqual([{ status: 'met' }])
  })
})
