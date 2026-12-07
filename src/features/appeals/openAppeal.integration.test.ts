import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  appealRow,
  appealsOf,
  childNodes,
  clockOf,
  errorOf,
  linksFrom,
  linksTo,
  nodeRow,
  placeHoldOn,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_APPEAL_HOLD } from '@/test/packs/xx/appealLifecycles'
import { postAction } from '@/test/panelForm'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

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

async function caseRowIsFree(applicationId: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${applicationId} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

async function rehearingOutcome(outcome: 'granted' | 'denied'): Promise<{ nodeId: string }> {
  const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
  await postAction(
    handle.db,
    w.world.staff,
    addAppealNodeAction,
    {
      parentId: nodeId ?? '',
      kind: 'rehearing_outcome',
      outcome,
      occurredOn: '2027-05-05',
      linked: 'no',
    },
    at('2027-05-05'),
  )
  const [row] = await childNodes(handle.db, nodeId ?? '')
  return { nodeId: row?.id ?? '' }
}

describe('opening an appeal case', () => {
  it('opens an appeal case linked to the decision it challenges, with its node', async () => {
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await appealRow(handle.db, appealId)).toMatchObject({
      lifecycleKey: 'xx.rehearing',
      state: 'filed',
      stateCategory: 'open',
      routeKey: 'xx.zba_rehearing',
    })
    expect(await linksTo(handle.db, w.app)).toEqual([
      expect.objectContaining({
        linkKind: 'xx.appeal_of',
        fromKind: 'appeal',
        fromId: appealId,
        targetTransitionId: w.decisionMoveId,
      }),
    ])
    expect(await nodeRow(handle.db, nodeId)).toMatchObject({
      kind: 'rehearing_motion',
      appealId,
      parentId: w.decisionNodeId,
      untimely: false,
    })
  })

  it('flags a late filing and meets the window clock on its filing date', async () => {
    const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-05-20'))
    expect(await nodeRow(handle.db, nodeId)).toMatchObject({ untimely: true })
    expect(await clockOf(handle.db, w.app, 'xx.appeal.rehearing')).toMatchObject({
      status: 'met',
      metOn: '2027-05-20',
    })
  })

  it('refuses a filing dated before its parent', async () =>
    expect(errorOf(await steps.open('xx.zba_rehearing', '2027-04-14'))).toBe('before_parent'))

  it('refuses a second court petition on one parent', async () => {
    await steps.open('xx.zba_court', '2027-05-01')
    expect(errorOf(await steps.open('xx.zba_court', '2027-05-02'))).toBe('duplicate_step')
  })

  it('refuses a route against a case held by a kind that admits no appeals', async () => {
    await placeHoldOn(handle.db, w.app, XX_APPEAL_HOLD, '2027-04-18')
    expect(errorOf(await steps.open('xx.zba_rehearing', '2027-04-20'))).toBe('hold_refuses_appeal')
  })

  it('writes the heard_as link when the appeal application is named', async () => {
    const { appealId } = unwrap(
      await steps.open('xx.admin_to_board', '2027-04-20', { heardAsApplicationId: w.appealApp }),
    )
    expect(await linksFrom(handle.db, appealId)).toContainEqual(
      expect.objectContaining({ linkKind: 'xx.heard_as', toId: w.appealApp }),
    )
  })

  it('records a challenge through the appeal node action', async () => {
    expect(
      await postAction(
        handle.db,
        w.world.staff,
        addAppealNodeAction,
        {
          parentId: w.decisionNodeId,
          kind: 'rehearing_motion',
          occurredOn: '2027-04-20',
          outcome: '',
          linked: 'no',
        },
        at('2027-04-20'),
      ),
    ).toMatchObject({ ok: true })
    expect(await appealsOf(handle.db, w.app)).toEqual([
      expect.objectContaining({ routeKey: 'xx.zba_rehearing', state: 'filed' }),
    ])
  })

  it('refuses a named route whose conditions the parent does not meet', async () => {
    const outcome = await rehearingOutcome('granted')
    expect(
      errorOf(await steps.open('xx.zba_court_after_rehearing', '2027-05-20', { parent: outcome })),
    ).toBe('route_not_allowed')
    expect(await appealsOf(handle.db, w.app)).toHaveLength(1)
  })

  it('opens a named route whose conditions the parent meets', async () => {
    const outcome = await rehearingOutcome('denied')
    expect(
      (await steps.open('xx.zba_court_after_rehearing', '2027-05-20', { parent: outcome })).ok,
    ).toBe(true)
  })

  it('waits for an office closure edit before it locks the challenged case', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = steps.open('xx.zba_rehearing', '2027-04-20')
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(w.app)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
