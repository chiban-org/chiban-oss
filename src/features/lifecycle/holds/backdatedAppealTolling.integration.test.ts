import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { recordAppeal, resolveAppeal } from '@/features/appeals/appeals'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { setActivePackForTest } from '@/features/packs/registry'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedByMove } from '@/test/issuedByMove'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-12-31T17:00:00Z')
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const appeal = (applicationId: string, filedOn: string) =>
  recordAppeal(
    handle.db,
    world.staff,
    { applicationId, filedOn: d(filedOn), appellantName: 'Abutter Smith' },
    signal,
    { now: NOW },
  )

const uphold = (applicationId: string, resolvedOn: string) =>
  resolveAppeal(
    handle.db,
    world.staff,
    { applicationId, resolvedOn: d(resolvedOn), outcome: 'permit_upheld' },
    signal,
    NOW,
  )

async function expirationDue(applicationId: string): Promise<string | null | undefined> {
  const [row] = await handle.db
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, 'town.bp.expiration')))
  return row?.due
}

describe('a second appeal dated inside an appeal already resolved', () => {
  it('extends the expiration by its own suspended days only', async () => {
    const { applicationId } = await issuedByMove(handle.db, world, {
      issuedOn: '2027-04-20',
      now: NOW,
    })
    expect(await expirationDue(applicationId)).toBe('2028-04-20')
    expect((await appeal(applicationId, '2027-05-01')).ok).toBe(true)
    expect((await uphold(applicationId, '2027-06-10')).ok).toBe(true)
    expect(await expirationDue(applicationId)).toBe('2028-05-30')
    expect((await appeal(applicationId, '2027-05-15')).ok).toBe(true)
    expect((await uphold(applicationId, '2027-06-20')).ok).toBe(true)
    expect(await expirationDue(applicationId)).toBe('2028-07-05')
  })
})
