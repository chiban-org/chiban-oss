import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { classificationScope } from '@/features/determinations/applicable'
import { determinationViews } from '@/features/determinations/panelView'
import { classificationOf } from '@/features/packs/probes/probe'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { xxWetlandRoleOnlyPack, xxWetlandStandaloneClockPack } from '@/test/packs/xx/wetlandLead'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function viewKeys(pack: StatePack): Promise<string[]> {
  setActivePackForTest(pack)
  const world: BoardWorld = await setupBoardWorld(handle.db, {
    pack,
    classificationKey: 'xx.board_variance',
  })
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  const views = await determinationViews(
    handle.db,
    id,
    'before_hearing',
    classificationScope(classificationOf('xx.board_variance')),
    signal,
  )
  return views.map((v) => v.key)
}

describe('determinationViews for a determination no notice names', () => {
  it('returns a form when only a conditional abutter role names it', async () => {
    expect(await viewKeys(xxWetlandRoleOnlyPack())).toEqual(['xx.wetland_buffer'])
  })

  it('returns a form when only a standalone clock rule names it', async () => {
    expect(await viewKeys(xxWetlandStandaloneClockPack())).toEqual(['xx.wetland_buffer'])
  })
})
