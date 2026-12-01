import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getLocalOptions } from '@/features/localOptions/settings'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal
let handle: TestDb

beforeAll(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})

describe('getLocalOptions', () => {
  it('defaults to permits on with the pack default code when nothing is published', async () => {
    expect(await getLocalOptions(handle.db, signal)).toEqual({
      key: 'default',
      values: { building_permits: true, building_code_choice: 'state_code' },
      facts: {},
    })
  })

  it('reads a published body through the declaration, ignoring undeclared keys', async () => {
    const admin = await staffActor(handle.db, 'admin')
    await publishLocalOptions(
      handle.db,
      admin,
      { building_code_choice: null, gone: true },
      { residents: 900 },
    )
    expect(await getLocalOptions(handle.db, signal)).toEqual({
      key: 'default',
      values: { building_permits: true, building_code_choice: null },
      facts: {},
    })
  })
})
