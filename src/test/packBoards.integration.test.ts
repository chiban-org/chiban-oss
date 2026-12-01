import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardForKind } from '@/features/boards/townBoards'
import { makeTestDb, type TestDb } from '@/test/db'
import { adoptPackBoardKeys } from '@/test/packBoards'
import { XX_PACK } from '@/test/packs/xx'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})

describe('adopting a pack board keys', () => {
  it('moves the seeded boards onto the fictional keys and keeps their ids', async () => {
    const planning = await boardForKind(handle.db, 'planning_board', signal)
    const appeals = await boardForKind(handle.db, 'zba', signal)
    await adoptPackBoardKeys(handle.db, XX_PACK)
    expect((await boardForKind(handle.db, 'land_board', signal))?.id).toBe(planning?.id)
    expect((await boardForKind(handle.db, 'review_panel', signal))?.id).toBe(appeals?.id)
    expect(await boardForKind(handle.db, 'zba', signal)).toBeNull()
  })
})
