import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBoard } from '@/features/boards/boardAdmin'
import { scheduleMeeting } from '@/features/boards/meetings'
import { activeEnforcementBoard } from '@/features/citations/enforcementBoard'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type EnforcementWorld, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_WITH_CODE_BOARD } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb
let world: EnforcementWorld

beforeEach(async () => {
  setActivePackForTest(XX_WITH_CODE_BOARD)
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function createCodeBoard(name: string) {
  return await createBoard(
    handle.db,
    world.admin,
    { name, shortName: name, kind: 'code_board' },
    signal,
  )
}

describe('the code enforcement board', () => {
  it('allows one code board per town and finds it as the enforcement board', async () => {
    const first = await createCodeBoard('Vellmora Code Board')
    if (!first.ok) throw new Error(`create failed: ${first.error}`)
    expect(await createCodeBoard('Second Code Board')).toEqual(err('kind_taken'))
    expect((await activeEnforcementBoard(handle.db, signal))?.id).toBe(first.value.boardId)
    setActivePackForTest(XX_PACK)
    expect(await activeEnforcementBoard(handle.db, signal)).toBeNull()
  })

  it('keeps meetings although it decides no applications', async () => {
    const made = await createCodeBoard('Vellmora Code Board')
    if (!made.ok) throw new Error(`create failed: ${made.error}`)
    const meeting = await scheduleMeeting(
      handle.db,
      world.staff,
      {
        boardId: made.value.boardId,
        meetingDate: '2027-04-13' as CivilDate,
        kind: 'regular',
        location: 'Town Hall',
      },
      signal,
    )
    expect(meeting.ok).toBe(true)
  })
})
