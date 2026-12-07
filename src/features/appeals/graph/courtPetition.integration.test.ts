import { describe, expect, it } from 'vitest'
import { makeTestDb } from '@/test/db'
import { clocksOf, graphSteps, nodeOf, nodesOf, pbDecision, useGraphWorld } from './graphWorld'

const g = useGraphWorld(makeTestDb)
const { add, added } = graphSteps(g)

describe('planning board routes', () => {
  it('planning board decision has no rehearing route', async () => {
    const { nodeId } = await pbDecision(g)
    expect(await add(nodeId, 'rehearing_motion', '2027-06-20')).toEqual({
      ok: false,
      error: 'route_not_allowed',
    })
  })

  it('a court petition on a planning board decision is timely on 2027-07-09', async () => {
    const { nodeId } = await pbDecision(g)
    const petition = await added(nodeId, 'court_petition', '2027-07-09')
    expect(await nodeOf(g, petition)).toMatchObject({ untimely: false, status: 'open' })
  })

  it('refuses a court petition dated before the planning board decision it follows and records nothing', async () => {
    const { nodeId, applicationId } = await pbDecision(g)
    const before = (await nodesOf(g, applicationId)).length
    expect(await add(nodeId, 'court_petition', '2020-01-01')).toEqual({
      ok: false,
      error: 'before_parent',
    })
    expect((await nodesOf(g, applicationId)).length).toBe(before)
  })

  it('accepts a court petition dated the same day as the decision', async () => {
    const { nodeId } = await pbDecision(g)
    const decided = (await nodeOf(g, nodeId)).occurredOn
    const result = await add(nodeId, 'court_petition', decided)
    expect(result.ok).toBe(true)
  })

  it('refuses a second court petition on the same parent and records nothing', async () => {
    const { nodeId, applicationId } = await pbDecision(g)
    const decided = (await nodeOf(g, nodeId)).occurredOn
    await added(nodeId, 'court_petition', decided)
    const before = (await nodesOf(g, applicationId)).length
    expect(await add(nodeId, 'court_petition', decided)).toEqual({
      ok: false,
      error: 'duplicate_step',
    })
    expect((await nodesOf(g, applicationId)).length).toBe(before)
  })

  it('court petition while a linked zba component is open is stayed', async () => {
    const { nodeId } = await pbDecision(g)
    const linked = await added(nodeId, 'board_appeal', '2027-06-20', { linkedComponent: true })
    expect(await nodeOf(g, linked)).toMatchObject({
      linkedPlanningNodeId: nodeId,
      status: 'open',
    })
    const petition = await added(nodeId, 'court_petition', '2027-07-01')
    expect((await nodeOf(g, petition)).status).toBe('stayed')
  })

  it('an unlinked zba appeal of a planning board decision is not a route', async () => {
    const { nodeId } = await pbDecision(g)
    expect(await add(nodeId, 'board_appeal', '2027-06-20')).toEqual({
      ok: false,
      error: 'route_not_allowed',
    })
  })

  it('linked component rehearing denied 2027-08-19 opens the planning board court window due 2027-09-20', async () => {
    const { nodeId, applicationId } = await pbDecision(g)
    const linked = await added(nodeId, 'board_appeal', '2027-06-20', { linkedComponent: true })
    const decision = await added(linked, 'appeals_decision', '2027-07-15', { outcome: 'denied' })
    const motion = await added(decision, 'rehearing_motion', '2027-08-05')
    const outcome = await added(motion, 'rehearing_outcome', '2027-08-19', { outcome: 'denied' })
    const rows = await clocksOf(g, applicationId)
    expect(rows.find((c) => c.ruleKey === 'nh.appeal.pb_court_after_zba')).toMatchObject({
      startDate: '2027-08-19',
      currentDue: '2027-09-20',
    })
    const petition = await added(outcome, 'court_petition', '2027-09-20')
    expect(await nodeOf(g, petition)).toMatchObject({ untimely: false, parentId: nodeId })
  })
})
