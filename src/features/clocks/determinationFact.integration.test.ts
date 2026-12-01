import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { packById, withPackForTest } from '@/features/packs/registry'
import { previewDeterminations } from '@/features/workflow/previewDeterminations'
import {
  type BoardWorld,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

const BASE = { classification: null, dwellingUnits: null, afterTheFact: false } as const
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

describe('determination facts from recorded answers', () => {
  it('fills the fact from a recorded yes', async () => {
    const id = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    await recordNoRegionalImpact(handle.db, world, id, 'yes')
    const filled = await factsWithDeterminations(handle.db, id, BASE)
    expect(filled.determinations).toEqual({ 'nh.regional_impact': true })
  })

  it('leaves the key out when nothing is recorded', async () => {
    const id = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    const filled = await factsWithDeterminations(handle.db, id, BASE)
    expect(filled.determinations).toEqual({})
  })
})

describe('preview determinations', () => {
  it('offers one checkbox labelled Regional impact for NH and none for Maine', () => {
    expect(previewDeterminations()).toEqual([
      { key: 'nh.regional_impact', label: 'Regional impact' },
    ])
    expect(withPackForTest(packById('me'), () => previewDeterminations())).toEqual([])
  })
})
