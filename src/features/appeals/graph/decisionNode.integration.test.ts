import { describe, expect, it } from 'vitest'
import { recordDecision } from '@/features/decisions/recordDecision'
import { BOARD_FIXTURE_NOW } from '@/test/boardFixtures'
import { makeTestDb } from '@/test/db'
import { FIXTURE_VOTES, heldPbHearing } from '@/test/hearingFixtures'
import { d, nodeOf, nodesOf, signal, useGraphWorld, zbaDecisionNode } from './graphWorld'

const g = useGraphWorld(makeTestDb)

describe('decision nodes', () => {
  it('recording a zba decision creates a appeals_decision node on the vote date', async () => {
    const made = await zbaDecisionNode(g)
    expect(await nodeOf(g, made.nodeId)).toMatchObject({
      kind: 'appeals_decision',
      occurredOn: '2027-04-15',
      outcome: 'approved',
      status: 'open',
      decisionId: made.decisionId,
    })
  })

  it('recording a planning board decision creates a planning_decision node', async () => {
    const held = await heldPbHearing(g.handle.db, g.world)
    await recordDecision(
      g.handle.db,
      g.world.staff,
      {
        applicationId: held.applicationId,
        hearingId: held.hearingId,
        votedOn: d('2027-06-09'),
        outcome: 'approved',
        motion: 'Approve.',
        votes: FIXTURE_VOTES,
        findings: 'Meets the regulations.',
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect((await nodesOf(g, held.applicationId)).map((n) => n.kind)).toEqual(['planning_decision'])
  })
})
