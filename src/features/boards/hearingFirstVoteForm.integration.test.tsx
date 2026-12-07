import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { and, eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, boardMeetings, caseEvents, completenessVotes } from '@/db/schema'
import { setAcceptanceMeeting } from '@/features/boards/acceptance'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { at } from '@/test/applicationMoveWorld'
import {
  type BoardWorld,
  boardIdOf,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { formsIn } from '@/test/htmlForms'
import { sectionOf } from '@/test/htmlSections'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { fixtureBoardKey } from '@/test/packBoards'
import { postAction } from '@/test/panelForm'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/page'
)
const { completenessVoteAction } = await import('@/app/(staff)/staff/boards/actions')

const signal = new AbortController().signal
const RECEIVED = '2027-03-02'
const MEETING = '2027-04-07'

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

interface HearingFirstCase {
  story: string
  pack: StatePack
  classificationKey: string
  building: string
  regional: boolean
}

async function caseAwaitingVote({ pack, classificationKey, building, regional }: HearingFirstCase) {
  setActivePackForTest(pack)
  const bindings =
    pack.manifest.classifications.find((c) => c.key === building)?.mandatoryRuleKeys ?? []
  const world: BoardWorld = await setupBoardWorld(handle.db, {
    pack,
    classificationKey,
    buildingType: { classification: building, bindings },
    zbaMeetings: [MEETING],
  })
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, RECEIVED)
  await issueListWithRecipients(handle.db, world, id, [recipient(1), recipient(2)], RECEIVED)
  if (regional) await recordNoRegionalImpact(handle.db, world, id)
  const boardId = await boardIdOf(handle.db, fixtureBoardKey('appeals'))
  const [meeting] = await handle.db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(eq(boardMeetings.boardId, boardId))
  const set = await setAcceptanceMeeting(
    handle.db,
    world.staff,
    { applicationId: id, meetingId: meeting?.id ?? '' },
    signal,
  )
  expect(set).toMatchObject({ ok: true })
  return { world, id, meetingId: meeting?.id ?? '' }
}

async function pageOf(world: BoardWorld, applicationId: string): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    world.staff,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    at(MEETING),
  )
  return html
}

const CASES: HearingFirstCase[] = [
  {
    story: 'a New Hampshire variance',
    pack: NH_PACK,
    classificationKey: 'nh.zba_variance',
    building: 'nh.building_permit',
    regional: true,
  },
  {
    story: 'a Maine board of appeals variance',
    pack: ME_PACK,
    classificationKey: 'me.boa_variance',
    building: 'me.building_permit',
    regional: false,
  },
  {
    story: 'a Kentucky conditional use',
    pack: KY_PACK,
    classificationKey: 'ky.boa_conditional_use',
    building: 'ky.bp_single_family',
    regional: false,
  },
]

describe.each(CASES)('$story at its designated acceptance meeting', (shape) => {
  it('shows the hearing scheduler and no vote form, as before lifecycles', async () => {
    const { world, id } = await caseAwaitingVote(shape)
    const html = await pageOf(world, id)
    expect(sectionOf(html, 'Do this now')).toContain('Schedule the hearing')
    expect(formsIn(html).filter((f) => 'votedOn' in f)).toEqual([])
    expect(html).not.toContain('name="outcome"')
  })

  it('accepts the application on a vote recorded through the vote action', async () => {
    const { world, id, meetingId } = await caseAwaitingVote(shape)
    const sent = await postAction(
      handle.db,
      world.staff,
      completenessVoteAction,
      { applicationId: id, meetingId, votedOn: MEETING, outcome: 'accepted', reason: '' },
      at(MEETING),
    )
    expect(sent).toMatchObject({ ok: true })
    const [app] = await handle.db
      .select({ state: applications.state, category: applications.stateCategory })
      .from(applications)
      .where(eq(applications.id, id))
    expect(app).toEqual({ state: 'under_review', category: 'open' })
    const votes = await handle.db
      .select({ outcome: completenessVotes.outcome, votedOn: completenessVotes.votedOn })
      .from(completenessVotes)
      .where(eq(completenessVotes.applicationId, id))
    expect(votes).toEqual([{ outcome: 'accepted', votedOn: MEETING }])
    const accepted = await handle.db
      .select({ on: caseEvents.effectiveOn })
      .from(caseEvents)
      .where(and(eq(caseEvents.caseId, id), eq(caseEvents.eventKey, 'application_accepted')))
    expect(accepted).toEqual([{ on: MEETING }])
  })
})
