import { and, eq } from 'drizzle-orm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  appealRow,
  appealsOf,
  childNodes,
  errorOf,
  linksTo,
  nodeRow,
  placeHoldOn,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_APPEAL_HOLD } from '@/test/packs/xx/appealLifecycles'
import { postAction, postMoveForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')
const { AppealSteps } = await import(
  '@/app/(staff)/staff/boards/appeals/[applicationId]/AppealSteps'
)

function grantedFormValue(): string {
  const html = renderToStaticMarkup(
    createElement(AppealSteps, { nodeChoices: [], today: '2027-05-10' }),
  )
  return /<option[^>]*value="([^"]*)"[^>]*>Appeal granted<\/option>/.exec(html)?.[1] ?? ''
}

const signal = new AbortController().signal
let handle: TestDb
let w: AppealCaseWorld
let steps: ReturnType<typeof appealCaseSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db)
  steps = appealCaseSteps(handle.db, w)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function postNode(parentId: string, kind: string, outcome: string, on: string) {
  return await postAction(
    handle.db,
    w.world.staff,
    addAppealNodeAction,
    { parentId, kind, outcome, occurredOn: on, linked: 'no' },
    at(on),
  )
}

async function permitOfAdminDecision(): Promise<string> {
  return (await nodeRow(handle.db, w.adminNodeId))?.applicationId ?? ''
}

async function issueMoveOf(applicationId: string): Promise<string> {
  const [move] = await handle.db
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(
      and(eq(caseTransitions.caseId, applicationId), eq(caseTransitions.transitionKey, 'issue')),
    )
  return move?.id ?? ''
}

function openOnMove(routeKey: string, moveId: string, filedOn: string) {
  return handle.db.transaction((tx) =>
    openAppeal(
      tx,
      w.world.staff,
      { routeKey, parent: { moveId }, filedOn: filedOn as CivilDate, appellantName: 'Abutter' },
      signal,
      at(filedOn),
    ),
  )
}

describe('board decisions on appeal cases', () => {
  it('records the board decision on a board appeal under its challenge node', async () => {
    const { appealId, nodeId } = unwrap(await steps.open('xx.admin_to_board', '2027-04-20'))
    expect(
      await postNode(nodeId ?? '', 'appeals_decision', grantedFormValue(), '2027-05-10'),
    ).toMatchObject({ ok: true })
    expect(await nodeRow(handle.db, nodeId)).toMatchObject({ status: 'resolved' })
    expect(await childNodes(handle.db, nodeId ?? '')).toEqual([
      expect.objectContaining({
        kind: 'appeals_decision',
        appealId,
        applicationId: await permitOfAdminDecision(),
        outcome: 'approved',
      }),
    ])
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'decided' })
  })

  it('hangs the decision after a granted rehearing under the rehearing outcome', async () => {
    const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    await postNode(nodeId ?? '', 'rehearing_outcome', 'granted', '2027-05-05')
    const [outcome] = await childNodes(handle.db, nodeId ?? '')
    expect(
      await postNode(outcome?.id ?? '', 'appeals_decision', 'approved', '2027-06-01'),
    ).toMatchObject({ ok: true })
    expect(await childNodes(handle.db, outcome?.id ?? '')).toEqual([
      expect.objectContaining({ kind: 'appeals_decision', outcome: 'approved' }),
    ])
  })
})

describe('appeals opened from a move', () => {
  it('opens an issuance appeal against the issuing move, with no node', async () => {
    const mover = applicationMover(handle.db, w.world, '2027-04-10')
    const permit = await mover.made('decided')
    unwrap(await mover.move(permit, w.world.staff, { purpose: 'issue' }, '2027-04-12'))
    const moveId = await issueMoveOf(permit)
    const { appealId, nodeId } = unwrap(
      await openOnMove('xx.issuance_appeal', moveId, '2027-04-20'),
    )
    expect(nodeId).toBeNull()
    expect(await linksTo(handle.db, permit)).toEqual([
      expect.objectContaining({ fromId: appealId, targetTransitionId: moveId }),
    ])
  })

  it('refuses a move superseded while the opener waits for the case lock', async () => {
    const mover = applicationMover(handle.db, w.world, '2027-04-10')
    const permit = await mover.made('decided')
    unwrap(await mover.move(permit, w.world.staff, { purpose: 'issue' }, '2027-04-12'))
    const moveId = await issueMoveOf(permit)
    const replacing = await holdOpen(handle.db, async (tx) => {
      await lockCaseRow(tx, { kind: 'application', id: permit })
      await tx
        .update(caseTransitions)
        .set({ supersededAt: at('2027-04-19') })
        .where(eq(caseTransitions.id, moveId))
    })
    const opening = openOnMove('xx.issuance_appeal', moveId, '2027-04-20')
    expect(await blockedOrSettled(handle.db, opening)).toBe('blocked')
    await replacing.commit()
    expect(errorOf(await opening)).toBe('route_not_allowed')
    expect(await appealsOf(handle.db, permit)).toEqual([])
  })

  it('refuses a move whose key the route does not list', async () =>
    expect(errorOf(await openOnMove('xx.issuance_appeal', w.decisionMoveId, '2027-04-20'))).toBe(
      'route_not_allowed',
    ))
})

describe('holds and owned moves on appeal cases', () => {
  it('admits a route that is admitted while the case is held', async () => {
    await placeHoldOn(handle.db, await permitOfAdminDecision(), XX_APPEAL_HOLD, '2027-04-18')
    expect((await steps.open('xx.admin_to_board', '2027-04-20')).ok).toBe(true)
  })

  it('refuses the upholding move posted to the generic case form', async () => {
    const { appealId } = unwrap(await steps.open('xx.admin_to_board', '2027-04-20'))
    expect(
      await postMoveForm(handle.db, w.world.staff, {
        ref: { kind: 'appeal', id: appealId },
        transitionKey: 'uphold_permit',
        rowVersion: 2,
        values: { acted_on: '2027-05-01' },
        now: at('2027-05-01'),
      }),
    ).toEqual({ ok: false, error: "Record the appeal outcome on the permit's Appeals panel." })
  })
})
