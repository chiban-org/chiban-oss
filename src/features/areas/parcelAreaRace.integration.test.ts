import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeParcelArea } from '@/features/areas/parcelAreas'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AreaWorld, setupAreaWorld } from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_ETJ, XX_UNINCORPORATED } from '@/test/packs/xx/areas'
import type { CivilDate } from '@/types/civilDate'

let handle: TestDb
let world: AreaWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAreaWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function assign(areaKind: string) {
  return {
    parcelId: world.plainParcel,
    areaKind,
    validFrom: '2027-03-01' as CivilDate,
    setByTransitionId: null,
    recordedBy: null,
  }
}

describe('two editors assigning an unassigned parcel at once', () => {
  it('gives the second the ordinary ordering refusal once the first commits', async () => {
    const first = await holdOpen(handle.db, (tx) => writeParcelArea(tx, assign(XX_ETJ)))
    const second = handle.db.transaction((tx) => writeParcelArea(tx, assign(XX_UNINCORPORATED)))
    const waited = await blockedOrSettled(handle.db, second)
    await first.commit()
    expect({ waited, second: await second }).toEqual({
      waited: 'blocked',
      second: { ok: false, error: 'before_current' },
    })
  })
})
