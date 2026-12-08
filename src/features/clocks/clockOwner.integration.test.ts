import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld
let applicationId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  applicationId = (await makeApplication(handle.db, world)).applicationId
})
afterEach(async () => {
  await handle.drop()
})

describe('clock owner', () => {
  it('writes the owner on every new clock', async () => {
    await handle.db.transaction((tx) =>
      startClocksFor(tx, applicationId, 'application_completed', d('2027-03-02'), signal),
    )
    const rows = await clocksForCase(handle.db, { kind: 'application', id: applicationId })
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row).toMatchObject({ caseKind: 'application', caseId: applicationId })
    }
  })

  it('throws on a clock with no application', () => {
    expect(() => clockApplicationId({ id: 'c1', caseKind: 'town_case', caseId: 'c9' })).toThrow(
      'A clock has no application',
    )
  })
})
