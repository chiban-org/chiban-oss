import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { classificationScope } from '@/features/determinations/applicable'
import { determinationViews } from '@/features/determinations/panelView'
import { classificationOf } from '@/features/packs/probes/probe'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { xxWetlandLeadPack } from '@/test/packs/xx/wetlandLead'

const signal = new AbortController().signal
const pack = xxWetlandLeadPack()
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack, classificationKey: 'xx.board_variance' })
})
afterEach(async () => {
  await handle.drop()
})

describe('determinationViews', () => {
  it('returns a form for a determination named only by a clock length case and a conditional role', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    const views = await determinationViews(
      handle.db,
      id,
      'before_hearing',
      classificationScope(classificationOf('xx.board_variance')),
      signal,
    )
    expect(views.map((v) => v.key)).toEqual(['xx.wetland_buffer'])
  })

  it('returns no form on the receipt panel for it', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    expect(
      await determinationViews(
        handle.db,
        id,
        'on_receipt',
        classificationScope(classificationOf('xx.board_variance')),
        signal,
      ),
    ).toEqual([])
  })
})
