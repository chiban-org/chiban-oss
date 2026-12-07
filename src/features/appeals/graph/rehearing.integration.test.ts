import { describe, expect, it } from 'vitest'
import { makeTestDb } from '@/test/db'
import { clocksOf, graphSteps, nodeOf, useGraphWorld, zbaDecisionNode } from './graphWorld'

const g = useGraphWorld(makeTestDb)
const { add, added } = graphSteps(g)

describe('zba rehearing and court', () => {
  it('rehearing motion on 2027-05-17 is timely after a 2027-04-15 vote', async () => {
    const { nodeId } = await zbaDecisionNode(g)
    const motion = await added(nodeId, 'rehearing_motion', '2027-05-17')
    expect((await nodeOf(g, motion)).untimely).toBe(false)
  })

  it('rehearing motion on 2027-05-18 is recorded untimely', async () => {
    const { nodeId } = await zbaDecisionNode(g)
    const motion = await added(nodeId, 'rehearing_motion', '2027-05-18')
    expect(await nodeOf(g, motion)).toMatchObject({ untimely: true, status: 'open' })
  })

  it('a timely rehearing motion meets the rehearing window clock', async () => {
    const { nodeId, applicationId } = await zbaDecisionNode(g)
    await add(nodeId, 'rehearing_motion', '2027-05-10')
    const rows = await clocksOf(g, applicationId)
    expect(rows.find((c) => c.ruleKey === 'nh.appeal.zba_rehearing')).toMatchObject({
      status: 'met',
      metOn: '2027-05-10',
    })
  })

  it('rehearing denied 2027-05-20 opens a court window due 2027-06-21', async () => {
    const { nodeId, applicationId } = await zbaDecisionNode(g)
    const motion = await added(nodeId, 'rehearing_motion', '2027-05-10')
    const outcome = await added(motion, 'rehearing_outcome', '2027-05-20', { outcome: 'denied' })
    const rows = await clocksOf(g, applicationId)
    expect(rows.find((c) => c.ruleKey === 'nh.appeal.zba_court')).toMatchObject({
      currentDue: '2027-06-21',
      status: 'running',
    })
    const late = await added(outcome, 'court_petition', '2027-06-22')
    expect((await nodeOf(g, late)).untimely).toBe(true)
  })

  it('rehearing granted leads to a new zba decision with its own rehearing window', async () => {
    const { nodeId, applicationId } = await zbaDecisionNode(g)
    const motion = await added(nodeId, 'rehearing_motion', '2027-05-10')
    const outcome = await added(motion, 'rehearing_outcome', '2027-05-20', { outcome: 'granted' })
    expect(await add(outcome, 'court_petition', '2027-06-01')).toEqual({
      ok: false,
      error: 'route_not_allowed',
    })
    await added(outcome, 'appeals_decision', '2027-06-24', { outcome: 'approved' })
    const rows = (await clocksOf(g, applicationId)).filter(
      (c) => c.ruleKey === 'nh.appeal.zba_rehearing',
    )
    expect(rows.find((c) => c.startDate === '2027-06-24')?.currentDue).toBe('2027-07-26')
  })

  it('a rehearing outcome needs an outcome', async () => {
    const { nodeId } = await zbaDecisionNode(g)
    const motion = await added(nodeId, 'rehearing_motion', '2027-05-10')
    expect(await add(motion, 'rehearing_outcome', '2027-05-20')).toEqual({
      ok: false,
      error: 'wrong_outcome',
    })
  })
})
