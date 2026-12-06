import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import { setAcceptanceMeeting } from '@/features/boards/acceptance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody, scheduleMeetings } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_INTAKE_LIFECYCLES, XX_SITE_PLAN_KEY } from '@/test/packs/xx/intakeLifecycles'
import { postAction, submitPanelForm } from '@/test/panelForm'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const SITE_TYPE = 'SP'
const VOTE_COUNT_KEYS = ['votes_for', 'votes_against', 'votes_abstain', 'votes_recused']

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    SITE_TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, SITE_TYPE, SITE_TYPE, {}, XX_INTAKE_LIFECYCLES),
  )
  await scheduleMeetings(handle.db, world.staff, 'appeals', ['2027-04-15'])
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submittedBoardCase(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', receivedDate: '2027-03-02' },
    at('2027-03-02'),
    SITE_TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

async function acceptanceMoves(target: CaseRef) {
  return (await caseTransitionsFor(handle.db, target)).filter((m) => m.transitionKey === 'accept')
}

describe('an acceptance vote records no invented counts', () => {
  it('stores the completeness vote without any vote count', async () => {
    const target = await submittedBoardCase()
    const boardId = await boardIdOf(handle.db, 'land_board')
    const [meeting] = await handle.db.query.boardMeetings.findMany({
      where: (m, { and, eq: equals }) =>
        and(equals(m.meetingDate, '2027-03-24'), equals(m.boardId, boardId)),
    })
    const meetingId = meeting?.id ?? ''
    await setAcceptanceMeeting(
      handle.db,
      world.staff,
      { applicationId: target.id, meetingId },
      signal,
    )
    const { completenessVoteAction } = await import('@/app/(staff)/staff/boards/actions')
    const voted = await postAction(
      handle.db,
      world.staff,
      completenessVoteAction,
      { applicationId: target.id, meetingId, votedOn: '2027-03-24', outcome: 'accepted' },
      at('2027-03-24'),
    )
    expect(voted).toMatchObject({ ok: true })
    const [move] = await acceptanceMoves(target)
    expect(move).toMatchObject({ outcome: 'accepted', decidedBy: { kind: 'body' } })
    expect(Object.keys(move?.payload ?? {}).filter((k) => VOTE_COUNT_KEYS.includes(k))).toEqual([])
    const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
    expect(row).toMatchObject({ state: 'under_review' })
  })

  it('records the acceptance from the panel form, which asks for no counts', async () => {
    const target = await submittedBoardCase()
    const recorded = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'accept',
      {
        outcome: 'accepted',
        voted_on: '2027-03-24',
        motion: 'Accept the application as complete.',
      },
      at('2027-03-24'),
    )
    expect(recorded).toMatchObject({ ok: true })
    const [move] = await acceptanceMoves(target)
    expect(Object.keys(move?.payload ?? {}).filter((k) => VOTE_COUNT_KEYS.includes(k))).toEqual([])
  })
})
