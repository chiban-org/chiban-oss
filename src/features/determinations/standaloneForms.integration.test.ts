import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadBoardPanel } from '@/features/boards/panelData'
import { recordDetermination } from '@/features/determinations/record'
import { loadStandaloneDeterminations } from '@/features/determinations/standaloneForms'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_BOARDLESS_DETERMINATION,
  XX_BOARDLESS_DETERMINATION_KEY,
} from '@/test/packs/xx/boardlessDetermination'
import { xxWetlandLeadPack } from '@/test/packs/xx/wetlandLead'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a determination a boardless permit needs for a mandatory clock', () => {
  let world: PermitWorld
  beforeEach(async () => {
    setActivePackForTest(XX_BOARDLESS_DETERMINATION)
    world = await setupPermitWorld(handle.db, {
      buildingType: { classification: 'xx.building_permit', bindings: ['xx.bp.decision'] },
    })
  })

  const load = (applicationId: string) =>
    loadStandaloneDeterminations(handle.db, world.staff, applicationId, signal)

  it('is offered on the staff application page, where no board panel offers it', async () => {
    const app = await makeApplication(handle.db, world, { state: 'submitted' })
    expect(await loadBoardPanel(handle.db, world.staff, app.applicationId, signal)).toBeNull()
    const loaded = await load(app.applicationId)
    expect(loaded?.determinations.map((d) => d.key)).toEqual([XX_BOARDLESS_DETERMINATION_KEY])
    expect(loaded?.canDetermine).toBe(true)
  })

  it('shows the recorded answer after staff record it', async () => {
    const app = await makeApplication(handle.db, world, { state: 'submitted' })
    const recorded = await recordDetermination(
      handle.db,
      world.staff,
      {
        applicationId: app.applicationId,
        key: XX_BOARDLESS_DETERMINATION_KEY,
        answer: 'inside',
        reason: '',
        supplierKey: null,
      },
      signal,
    )
    expect(recorded.ok).toBe(true)
    const [view] = (await load(app.applicationId))?.determinations ?? []
    expect(view?.current.answer).toBe('inside')
    expect(view?.recordedText).not.toBeNull()
  })

  it('offers no form once the application is closed', async () => {
    const app = await makeApplication(handle.db, world, { state: 'withdrawn' })
    expect((await load(app.applicationId))?.canDetermine).toBe(false)
  })
})

describe('a determination the board panel already offers', () => {
  it('is not offered a second time', async () => {
    const pack = xxWetlandLeadPack()
    setActivePackForTest(pack)
    const world = await setupBoardWorld(handle.db, { pack, classificationKey: 'xx.board_variance' })
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    const board = await loadBoardPanel(handle.db, world.staff, id, signal)
    expect(board?.determinations.map((d) => d.key)).toEqual(['xx.wetland_buffer'])
    expect(await loadStandaloneDeterminations(handle.db, world.staff, id, signal)).toBeNull()
  })
})
