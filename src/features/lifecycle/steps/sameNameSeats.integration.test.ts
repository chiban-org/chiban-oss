import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { boardMemberships } from '@/db/schema'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import {
  SEEK_USE_VARIANCE,
  XX_CLASS_ONE,
  XX_SEATS_PACK,
} from '@/test/packs/xx/vocabulary/votesSeats'
import { seatMember, setupVotesWorld, votesCase } from '@/test/packs/xx/vocabulary/votesWorld'
import { submitPanelForm } from '@/test/panelForm'

let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('two seated members with one display name', () => {
  it('refuses a seat-checked ballot and asks staff to rename one of them', async () => {
    handle = await makeTestDb()
    const world = await setupVotesWorld(handle.db, XX_SEATS_PACK)
    const twin = await seatMember(handle.db, world, 'Avery Stone')
    await handle.db
      .update(boardMemberships)
      .set({ seatClass: XX_CLASS_ONE })
      .where(eq(boardMemberships.id, twin))
    const applicationId = await votesCase(world)
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        { kind: 'application', id: applicationId },
        SEEK_USE_VARIANCE,
        { acted_on: '2027-04-01' },
        at('2027-04-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'approved',
        votes: {
          'Avery Stone': 'for',
          'Robin Vale': 'for',
          'Morgan Reed': 'for',
          'Casey Lund': 'for',
          'Drew Hale': 'against',
        },
      }),
    ).toEqual({ ok: false, error: moveProblemCopy('member_name_shared:Avery Stone') })
  })
})
