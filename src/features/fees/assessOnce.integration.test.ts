import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VESTING_PACK } from '@/test/packs/xx/vesting'
import { setupVestingWorld } from '@/test/vestingWorld'

const lookups = vi.hoisted(() => ({ count: 0 }))

vi.mock('@/features/vesting/active', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/features/vesting/active')>()
  return {
    ...real,
    vestedRecord: (...args: Parameters<typeof real.vestedRecord>) => {
      lookups.count += 1
      return real.vestedRecord(...args)
    },
  }
})

let handle: TestDb
let v: Awaited<ReturnType<typeof setupVestingWorld>>

beforeEach(async () => {
  handle = await makeTestDb()
  v = await setupVestingWorld(handle.db, XX_VESTING_PACK)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a fee assessment on a vesting pack', () => {
  it('looks up the vesting record once', async () => {
    const app = await v.fileFirstPermit('2027-03-01')
    lookups.count = 0
    await v.assessedTotal(app, 'at_intake', '2027-03-05')
    expect(lookups.count).toBe(1)
  })
})
