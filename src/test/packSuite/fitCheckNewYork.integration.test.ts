import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { boardMemberships, users } from '@/db/schema'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { projectCaseOf } from '@/features/projects/projectCases'
import { makeApplication } from '@/test/applicationFixtures'
import { boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  runClocksDaily,
  submitAsApplicant,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { type ActionHow, clockDue, move, staff } from '@/test/packSuite/fitCheckMoves'
import { lifecyclePinText } from '@/test/packSuite/lifecycles'
import { expectPin } from '@/test/packSuite/pins'
import {
  XX_NY_DECISION,
  XX_NY_PACK,
  XX_NY_SITE_PLAN_CLASSIFICATION,
  XX_NY_TYPES,
} from '@/test/packs/xx/fitCheck/newYork'
import { ballotLines, castBy, SEVENTH_MEMBER } from '@/test/packs/xx/vocabulary/votesWorld'

const signal = new AbortController().signal
let handle: TestDb
let db: Db
let world: LifecycleWorld
let project: CaseRef
let sitePlan: CaseRef
let specialUse: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  db = handle.db
  setActivePackForTest(XX_NY_PACK)
  const board = await setupBoardWorld(db, {
    pack: XX_NY_PACK,
    classificationKey: XX_NY_SITE_PLAN_CLASSIFICATION,
    pbMeetings: ['2027-01-29', '2027-03-10'],
  })
  for (const type of XX_NY_TYPES) {
    await saveAndPublish(db, board.admin, 'application_type', type.key, type)
  }
  world = {
    ...board,
    landBoardId: await boardIdOf(db, 'land_board'),
    reviewPanelId: await boardIdOf(db, 'review_panel'),
  }
  await seatSeventhMember()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function seatSeventhMember(): Promise<void> {
  const [user] = await db
    .insert(users)
    .values({ email: 'member7@vellmora.example', displayName: SEVENTH_MEMBER, kind: 'public' })
    .returning({ id: users.id })
  await db.insert(boardMemberships).values({
    userId: user?.id ?? '',
    boardId: world.landBoardId,
    title: 'member',
    termStart: '2026-01-01',
    createdBy: world.admin.userId,
  })
}

async function file(typeKey: string, receivedOn: string): Promise<CaseRef> {
  const now = new Date(`${receivedOn}T12:00:00Z`)
  const { applicationId } = await makeApplication(db, world, {}, now, typeKey)
  expect(await submitAsApplicant(db, world, applicationId, now)).toMatchObject({ ok: true })
  const ref: CaseRef = { kind: 'application', id: applicationId }
  expect(await move(db, world, ref, 'take_up', staff(), receivedOn)).toEqual({ error: null })
  return ref
}

async function openProject(receivedOn: string, members: readonly string[]): Promise<void> {
  const filed: CaseRef[] = []
  for (const typeKey of members) filed.push(await file(typeKey, receivedOn))
  ;[sitePlan, specialUse] = filed as [CaseRef, CaseRef]
  const opened = await projectCaseOf(db, world.projectId)
  expect(opened).not.toBeNull()
  project = opened as CaseRef
}

async function reachReferral(options: { referredOn: string }): Promise<void> {
  await openProject('2027-01-04', ['SP', 'SU'])
  await move(db, world, project, 'negative_declaration', staff(), '2027-02-01')
  for (const m of [sitePlan, specialUse]) {
    expect(await move(db, world, m, 'refer', referral(), options.referredOn)).toEqual({
      error: null,
    })
  }
}

function referral() {
  return staff({ recipient_name: 'Vellmora County Planning' })
}

function reply(outcome: string) {
  return staff({ outcome })
}

async function ballot(
  ref: CaseRef,
  outcome: string,
  counts: { for: number; against: number },
  on: string,
): Promise<ActionHow> {
  const meetings = await db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.boardId, world.landBoardId), eq(m.meetingDate, on)),
  })
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return {
    action: recordDecisionWithoutHearingAction,
    entries: {
      applicationId: ref.id,
      meetingId: meetings[0]?.id ?? '',
      votedOn: on,
      outcome,
      motion: `Move to ${outcome}.`,
      votes: ballotLines(castBy(counts)),
      findings: 'The application meets each criterion of the act.',
    },
  }
}

async function decide(
  ref: CaseRef,
  outcome: string,
  counts: { for: number; against: number },
  on: string,
) {
  return await move(db, world, ref, 'decide', await ballot(ref, outcome, counts, on), on)
}

const NO_PAYLOAD: Record<string, unknown> = {}

async function counted(ref: CaseRef) {
  const decided = (await caseTransitionsFor(db, ref)).filter((t) => t.transitionKey === 'decide')
  const p = (decided.at(-1)?.payload ?? NO_PAYLOAD) as Record<string, unknown>
  return [p.votes_for, p.votes_against, p.body_size]
}

async function states(refs: readonly CaseRef[]) {
  return await Promise.all(refs.map(async (r) => (await loadCaseRow(db, r))?.state))
}

async function pin(label: string): Promise<void> {
  const parts = [
    ['project', project],
    ['site plan', sitePlan],
    ['special use', specialUse],
  ] as const
  const texts = await Promise.all(
    parts.map(
      async ([name, ref]) => `# ${name}\n${await lifecyclePinText(db, ref, { holds: true })}`,
    ),
  )
  await expectPin('xx', 'fitCheck', texts.join('\n'), label)
}

describe('a New York project with one SEQRA review and a county referral override', () => {
  it('needs a majority plus one against a timely county disapproval and a simple majority otherwise', async () => {
    await openProject('2027-01-04', ['SP', 'SU'])
    expect((await decide(sitePlan, 'approved', { for: 5, against: 2 }, '2027-01-29')).error).toBe(
      'invalid_transition',
    )
    const early = await blockedMoves(db, sitePlan, world.staff, signal, at16('2027-01-29'))
    expect(early.find((b) => b.transitionKey === 'decide')?.reasons.join(' ')).toContain(
      'Lead agency review complete',
    )
    expect(await move(db, world, project, 'negative_declaration', staff(), '2027-02-01')).toEqual({
      error: null,
    })
    expect(await clockDue(db, sitePlan, XX_NY_DECISION)).toBe('2027-04-05')
    for (const m of [sitePlan, specialUse]) {
      expect(await move(db, world, m, 'refer', referral(), '2027-02-02')).toEqual({ error: null })
    }
    expect(
      await move(db, world, sitePlan, 'county_reply', reply('disapprove'), '2027-02-19'),
    ).toEqual({ error: null })
    await runClocksDaily(db, '2027-03-05')
    expect((await transitionRows(db, specialUse)).at(-1)?.[0]).toBe('county_silent')
    expect((await decide(sitePlan, 'approved', { for: 4, against: 3 }, '2027-03-10')).error).toBe(
      'threshold_not_met',
    )
    expect(await decide(sitePlan, 'approved', { for: 5, against: 2 }, '2027-03-10')).toEqual({
      error: null,
    })
    expect(await decide(specialUse, 'approved', { for: 4, against: 3 }, '2027-03-10')).toEqual({
      error: null,
    })
    expect(await states([sitePlan, specialUse])).toEqual(['granted', 'granted'])
    expect([await counted(sitePlan), await counted(specialUse)]).toEqual([
      [5, 2, 7],
      [4, 3, 7],
    ])
    await pin('ny project referral')
  })

  it('disregards a county disapproval that arrives less than 2 days before the vote', async () => {
    await reachReferral({ referredOn: '2027-02-12' })
    expect(
      await move(db, world, sitePlan, 'county_reply', reply('disapprove'), '2027-03-09'),
    ).toEqual({ error: null })
    expect(await decide(sitePlan, 'approved', { for: 4, against: 3 }, '2027-03-10')).toEqual({
      error: null,
    })
    expect(await states([sitePlan])).toEqual(['granted'])
    expect(await counted(sitePlan)).toEqual([4, 3, 7])
  })

  it('takes a reply to a second referral after the first ended in silence', async () => {
    await reachReferral({ referredOn: '2027-02-02' })
    await runClocksDaily(db, '2027-03-05')
    expect((await transitionRows(db, specialUse)).at(-1)?.[0]).toBe('county_silent')
    expect(
      (await move(db, world, specialUse, 'county_reply', reply('disapprove'), '2027-03-06')).error,
    ).toBe('condition_unmet')
    expect(await move(db, world, specialUse, 'refer', referral(), '2027-03-06')).toEqual({
      error: null,
    })
    expect(
      await move(db, world, specialUse, 'county_reply', reply('disapprove'), '2027-03-08'),
    ).toEqual({ error: null })
    expect((await decide(specialUse, 'approved', { for: 4, against: 3 }, '2027-03-10')).error).toBe(
      'threshold_not_met',
    )
  })
})
