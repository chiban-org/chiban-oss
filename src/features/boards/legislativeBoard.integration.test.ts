import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { createBoard } from '@/features/boards/boardAdmin'
import { boardBehaviour, boardsKeepingMeetings } from '@/features/boards/boardFunctions'
import { loadBoardsView } from '@/features/boards/boardsView'
import { scheduleMeeting } from '@/features/boards/meetings'
import { updateBoardMember } from '@/features/boards/memberEdit'
import { inviteBoardMember } from '@/features/boards/members'
import { loadMembersView } from '@/features/boards/membersView'
import { activeBoards } from '@/features/boards/townBoards'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { setActivePackForTest } from '@/features/packs/registry'
import { legislativeBoardShort } from '@/features/packs/vocabulary'
import { boardIdOf } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let staff: Actor
let council: { boardId: string }

beforeAll(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  staff = world.staff
  council = { boardId: world.councilId }
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the legislative board function', () => {
  it('gives the legislative function its behaviour', () => {
    expect(boardBehaviour('council')).toMatchObject({
      decidesApplications: true,
      holdsHearings: false,
      uniquePerTown: true,
      acceptanceBeforeHearing: false,
      hearsAppeals: false,
      keepsMeetings: false,
    })
    expect(boardBehaviour('land_board').keepsMeetings).toBe(true)
    expect(legislativeBoardShort()).toBe('Council')
  })

  it('refuses a second council', async () =>
    expect(
      (
        await createBoard(
          handle.db,
          world.admin,
          { kind: 'council', name: 'Second', shortName: 'Second' },
          signal,
        )
      ).ok,
    ).toBe(false))

  it('refuses a meeting for a council', async () =>
    expect(
      await scheduleMeeting(
        handle.db,
        staff,
        { boardId: council.boardId, meetingDate: d('2027-03-01'), kind: 'regular' },
        signal,
      ),
    ).toEqual(err('no_meetings')))

  it('refuses a member invitation to a council', async () => {
    const invited = await inviteBoardMember(
      handle.db,
      createMemoryTransport(),
      staff,
      {
        email: 'council.member@alderpond.example',
        displayName: 'Council Member',
        boardId: council.boardId,
        title: 'member',
        termStart: d('2027-01-01'),
      },
      signal,
    )
    expect(invited.ok ? null : invited.error).toBe('no_meetings')
  })

  it('refuses moving an existing member onto a council', async () => {
    const invited = await inviteBoardMember(
      handle.db,
      createMemoryTransport(),
      staff,
      {
        email: 'planning.member@alderpond.example',
        displayName: 'Planning Member',
        boardId: await boardIdOf(handle.db, 'land_board'),
        title: 'member',
        termStart: d('2027-01-01'),
      },
      signal,
    )
    if (!invited.ok) throw new Error(invited.error)
    expect(
      await updateBoardMember(
        handle.db,
        staff,
        {
          membershipId: invited.value.membershipId,
          displayName: 'Planning Member',
          email: 'planning.member@alderpond.example',
          boardId: council.boardId,
          title: 'member',
          termStart: d('2027-01-01'),
          termEnd: null,
        },
        signal,
      ),
    ).toEqual(err('no_meetings'))
  })

  it('lists a council with no meetings', async () => {
    const view = await loadBoardsView(handle.db, staff, signal)
    const section = view?.sections.find((s) => s.boardKind === 'council')
    expect(section).toMatchObject({ keepsMeetings: false, meetings: [] })
  })

  it('offers no council in the add meeting and member board lists', async () => {
    const meetingBoards = boardsKeepingMeetings(await activeBoards(handle.db))
    expect(meetingBoards.map((b) => b.id)).not.toContain(council.boardId)
    expect(meetingBoards.length).toBeGreaterThan(0)
    const members = await loadMembersView(
      handle.db,
      staff,
      {
        today: '2027-03-01',
        tab: 'active',
        sort: { key: 'name', dir: 'asc' },
        limit: 50,
        offset: 0,
      },
      signal,
    )
    const optionIds = members?.boardOptions.map(([id]) => id) ?? []
    expect(optionIds).not.toContain(council.boardId)
    expect(optionIds.length).toBeGreaterThan(0)
  })
})
