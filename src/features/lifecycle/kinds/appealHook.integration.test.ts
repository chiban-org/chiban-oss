import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealStatusOf } from '@/features/appeals/appealStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  childNodes,
  clockOf,
  linksTo,
  nodeRow,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction, postMoveForm, submitPanelForm } from '@/test/panelForm'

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

const appeal = (id: string) => ({ kind: 'appeal', id }) as const

async function denyRehearing(nodeId: string, on: string) {
  return await postAction(
    handle.db,
    w.world.staff,
    addAppealNodeAction,
    {
      parentId: nodeId,
      kind: 'rehearing_outcome',
      outcome: 'denied',
      occurredOn: on,
      linked: 'no',
    },
    at(on),
  )
}

describe('the appeal kind hook', () => {
  it('resolves the motion node and adds the outcome node under it on the board vote', async () => {
    const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await denyRehearing(nodeId ?? '', '2027-05-05')).toMatchObject({ ok: true })
    expect(await nodeRow(handle.db, nodeId)).toMatchObject({ status: 'resolved' })
    expect(await childNodes(handle.db, nodeId ?? '')).toEqual([
      expect.objectContaining({
        kind: 'rehearing_outcome',
        outcome: 'denied',
        occurredOn: '2027-05-05',
      }),
    ])
  })

  it('starts the court window on the original application with the outcome fact', async () => {
    const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    await denyRehearing(nodeId ?? '', '2027-05-05')
    expect(await clockOf(handle.db, w.app, 'xx.appeal.zba_court')).toMatchObject({
      status: 'running',
      startDate: '2027-05-05',
    })
  })

  it('starts the court window on the challenged application when the appeal is heard as another', async () => {
    const { nodeId } = unwrap(
      await steps.open('xx.zba_rehearing', '2027-04-20', { heardAsApplicationId: w.appealApp }),
    )
    await denyRehearing(nodeId ?? '', '2027-05-05')
    expect(await clockOf(handle.db, w.app, 'xx.appeal.zba_court')).toMatchObject({
      status: 'running',
      startDate: '2027-05-05',
    })
  })

  it('reads the resolution through appealStatusOf', async () => {
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    await denyRehearing(nodeId ?? '', '2027-05-05')
    expect(await appealStatusOf(handle.db, appealId)).toMatchObject({
      filedOn: '2027-04-20',
      resolvedOn: '2027-05-05',
      outcome: 'rehearing_denied',
    })
  })

  it('refuses the board vote posted to the generic case form, naming the decision page', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await postMoveForm(handle.db, w.world.staff, {
        ref: appeal(appealId),
        transitionKey: 'rule',
        rowVersion: 1,
        values: { outcome: 'rehearing_denied', voted_on: '2027-05-05' },
        now: at('2027-05-05'),
      }),
    ).toEqual({ ok: false, error: "Record this vote on the board's decision page." })
  })

  it('refuses the opening move posted to the generic case form', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await postMoveForm(handle.db, w.world.staff, {
        ref: appeal(appealId),
        transitionKey: 'file',
        rowVersion: 2,
        values: { acted_on: '2027-04-21' },
        now: at('2027-04-21'),
      }),
    ).toEqual({ ok: false, error: 'This appeal was opened when it was filed.' })
  })

  it('withdraws through the generic case form and marks the node withdrawn', async () => {
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await submitPanelForm(
        handle.db,
        w.world.staff,
        appeal(appealId),
        'withdraw',
        { acted_on: '2027-04-25' },
        at('2027-04-25'),
      ),
    ).toMatchObject({ ok: true })
    expect(await nodeRow(handle.db, nodeId)).toMatchObject({ status: 'withdrawn' })
  })

  it('links a court petition from the appeal case, not the node', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_court', '2027-05-01'))
    expect(await linksTo(handle.db, w.app)).toContainEqual(
      expect.objectContaining({ fromKind: 'appeal', fromId: appealId }),
    )
  })
})
