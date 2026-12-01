import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { activeBoards } from '@/features/boards/townBoards'
import { addBoard } from '@/test/boardReviewFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb

beforeAll(async () => {
  handle = await makeTestDb()
  await addBoard(handle.db, {
    kind: 'heritage_commission',
    name: 'Alder Pond Heritage Commission',
    shortName: 'Heritage',
  })
  await addBoard(handle.db, {
    kind: 'conservation_commission',
    name: 'Alder Pond Conservation Commission',
    shortName: 'Conservation',
  })
})
afterAll(async () => {
  await handle.drop()
})

describe('town board order', () => {
  it('orders planning, then appeals, then the rest by name', async () => {
    expect((await activeBoards(handle.db)).map((b) => b.kind)).toEqual([
      'planning_board',
      'zba',
      'conservation_commission',
      'heritage_commission',
    ])
  })
})
