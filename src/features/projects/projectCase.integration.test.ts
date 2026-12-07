import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { caseEvents, projects } from '@/db/schema'
import { projectFinality } from '@/features/appeals/projectFinality'
import { startClocksFor } from '@/features/clocks/startClocks'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { BOARD_FIXTURE_NOW } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import {
  XX_FINAL_APPROVAL_WINDOW,
  XX_LAND_BOARD_FINAL_WINDOW,
  XX_PROJECT_FINALITY,
  XX_PROJECT_FINALITY_BOARD_WINDOW,
  XX_PROJECT_MEMBER_KEY,
} from '@/test/packs/xx/projectFinality'
import { postAction, postMoveForm } from '@/test/panelForm'
import {
  clocksOf,
  d,
  decide,
  dropAfterEach,
  finalityWorld as fw,
  PB_VOTE,
  projectCaseRef,
  rowIsFree,
  SUB_TYPE_KEY,
  signal,
  underPack,
  underReview,
} from '@/test/projectFinalityFixtures'

const db = (): TestDb['db'] => fw.handle.db

const FINAL_ON = '2027-05-12'
const OWNED_COPY = 'Record the last municipal approval on the board decision page.'

async function finalApprovalResult(on: string, board: 'planning_board' | 'zba' = 'planning_board') {
  const plan = await underReview(board === 'zba' ? fw.world.zbaTypeKey : SUB_TYPE_KEY)
  const decisionId = await decide(plan, board)
  const { markLastApprovalAction } = await import(
    '@/app/(staff)/staff/boards/decisions/[decisionId]/finalApprovalActions'
  )
  return await postAction(
    db(),
    fw.world.staff,
    markLastApprovalAction,
    { decisionId, approvedOn: on },
    BOARD_FIXTURE_NOW,
  )
}

async function finalApproval(on: string, board: 'planning_board' | 'zba' = 'planning_board') {
  expect(await finalApprovalResult(on, board)).toMatchObject({ ok: true })
}

async function approveMember(): Promise<string> {
  const member = await underReview(fw.world.zbaTypeKey)
  await decide(member, 'zba')
  return member
}

async function deliveredEvents(applicationId: string) {
  return await db()
    .select()
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.caseKind, 'application'),
        eq(caseEvents.caseId, applicationId),
        isNotNull(caseEvents.deliveredFrom),
      ),
    )
}

async function startedOn(applicationId: string) {
  return (await clocksOf(applicationId, XX_FINAL_APPROVAL_WINDOW.key)).map((c) => c.startDate)
}

dropAfterEach()

describe('a project case that runs the last municipal approval', () => {
  underPack(XX_PROJECT_FINALITY)

  it('links every filed application of the project to its project case', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    const project = await projectCaseRef()
    expect(
      (await linksOf(db(), { kind: 'application', id: variance })).map((l) => [
        l.linkKind,
        l.fromKind,
        l.fromId,
      ]),
    ).toEqual([[XX_PROJECT_MEMBER_KEY, 'project_case', project?.id]])
  })

  it('delivers the final approval to approved members with its date and board', async () => {
    const siteplan = await approveMember()
    await finalApproval(FINAL_ON)
    expect(await startedOn(siteplan)).toEqual([FINAL_ON])
    expect(await projectFinality(db(), fw.world.projectId, signal)).toEqual({
      finalOn: FINAL_ON,
      finalReviewBoard: 'land_board',
    })
    expect((await deliveredEvents(siteplan)).map((e) => e.payload)).toEqual([
      { finalReviewBoard: 'land_board' },
    ])
    const project = await projectCaseRef()
    const moves = project === null ? [] : await caseTransitionsFor(db(), project)
    expect(moves.map((m) => [m.outcome, m.payload])).toEqual([
      [null, { acted_on: FINAL_ON, final_review_board: 'land_board' }],
    ])
  })

  it('skips a member that is not approved', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    await decide(variance, 'zba', {
      outcome: 'denied',
      reasonsForDisapproval: 'The hardship is self-created.',
    })
    await finalApproval(FINAL_ON)
    expect(await startedOn(variance)).toEqual([])
    expect(await deliveredEvents(variance)).toEqual([])
  })

  it('gives a member approved later the original event and date', async () => {
    await finalApproval(FINAL_ON)
    const lateMember = await approveMember()
    expect(await startedOn(lateMember)).toEqual([FINAL_ON])
    expect(await deliveredEvents(lateMember)).toEqual([
      expect.objectContaining({
        eventKey: 'project_final_approval',
        effectiveOn: FINAL_ON,
        source: 'link',
      }),
    ])
  })

  it('delivers once however often the member moves', async () => {
    const lateMember = await underReview(fw.world.zbaTypeKey)
    await finalApproval(FINAL_ON)
    await decide(lateMember, 'zba')
    for (const on of ['2027-05-20', '2027-05-21'])
      await db().transaction((tx) =>
        startClocksFor(tx, lateMember, 'decision_filed', d(on), signal),
      )
    expect(await deliveredEvents(lateMember)).toHaveLength(1)
  })

  it('refuses a second final approval', async () => {
    await finalApproval(FINAL_ON)
    expect(await finalApprovalResult('2027-05-13')).toMatchObject({ ok: false })
    expect(await projectFinality(db(), fw.world.projectId, signal)).toMatchObject({
      finalOn: FINAL_ON,
    })
  })

  it('refuses the final approval posted to the generic case form', async () => {
    await underReview(fw.world.zbaTypeKey)
    const ref = await projectCaseRef()
    if (ref === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no project case')
    expect(
      await postMoveForm(db(), fw.world.staff, {
        ref,
        transitionKey: 'final_approval',
        rowVersion: 1,
        values: { acted_on: FINAL_ON, final_review_board: 'land_board' },
        now: BOARD_FIXTURE_NOW,
      }),
    ).toEqual({ ok: false, error: OWNED_COPY })
  })

  it('waits for an office closure edit before it locks the members', async () => {
    const siteplan = await approveMember()
    const plan = await underReview(SUB_TYPE_KEY)
    const decisionId = await decide(plan, 'planning_board')
    const closure = await holdOpen(db(), (tx) => lockClosuresExclusive(tx))
    const running = markInOwnTransaction(decisionId, FINAL_ON)
    const waited = await blockedOrSettled(db(), running)
    const free = await rowIsFree('applications', siteplan)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('locks the members it delivers to in id order', async () => {
    const [first, second] = [await approveMember(), await approveMember()].sort()
    const plan = await underReview(SUB_TYPE_KEY)
    const decisionId = await decide(plan, 'planning_board')
    const holder = await holdOpen(db(), (tx) =>
      tx.execute(sql`select id from applications where id = ${first} for update`),
    )
    const running = markInOwnTransaction(decisionId, FINAL_ON)
    const waited = await blockedOrSettled(db(), running)
    const free = await rowIsFree('applications', second ?? '')
    await holder.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before it locks the project when opening its case', async () => {
    const [other] = await db()
      .insert(projects)
      .values({
        parcelId: fw.world.parcelId,
        title: 'Second phase',
        createdBy: fw.world.staff.userId,
      })
      .returning({ id: projects.id })
    const projectId = other?.id ?? ''
    const { ensureProjectCase } = await import('@/features/projects/projectCases')
    const closure = await holdOpen(db(), (tx) => lockClosuresExclusive(tx))
    const running = db().transaction((tx) => ensureProjectCase(tx, projectId, d(PB_VOTE), signal))
    const waited = await blockedOrSettled(db(), running)
    const free = await rowIsFree('projects', projectId)
    await closure.commit()
    expect(await running).toMatchObject({ kind: 'project_case' })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})

async function landBoardWindow(applicationId: string) {
  return (await clocksOf(applicationId, XX_LAND_BOARD_FINAL_WINDOW.key)).map((c) => c.startDate)
}

describe('a window that depends on which board gave the final approval', () => {
  underPack(XX_PROJECT_FINALITY_BOARD_WINDOW)

  it('starts on a member when the land board gave the final approval', async () => {
    const member = await approveMember()
    await finalApproval(FINAL_ON, 'planning_board')
    expect(await landBoardWindow(member)).toEqual([FINAL_ON])
  })

  it('reaches a member approved later with the same board', async () => {
    await finalApproval(FINAL_ON, 'planning_board')
    const lateMember = await approveMember()
    expect(await landBoardWindow(lateMember)).toEqual([FINAL_ON])
  })

  it('starts nowhere when another board gave the final approval', async () => {
    const member = await approveMember()
    await finalApproval(FINAL_ON, 'zba')
    expect(await startedOn(member)).toEqual([FINAL_ON])
    expect(await landBoardWindow(member)).toEqual([])
  })
})

async function markInOwnTransaction(decisionId: string, on: string) {
  const { markLastMunicipalApproval } = await import('@/features/appeals/projectFinality')
  return await markLastMunicipalApproval(
    db(),
    fw.world.staff,
    { decisionId, approvedOn: d(on) },
    signal,
    BOARD_FIXTURE_NOW,
  )
}
