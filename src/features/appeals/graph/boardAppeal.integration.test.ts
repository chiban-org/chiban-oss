import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { addAppealNode } from '@/features/appeals/graph'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FIXTURE_NOW } from '@/test/boardFixtures'
import { makeTestDb } from '@/test/db'
import {
  d,
  type GraphWorld,
  graphSteps,
  nodeOf,
  signal,
  useGraphWorld,
  zbaDecisionNode,
} from './graphWorld'

const g = useGraphWorld(makeTestDb)
const { added } = graphSteps(g)

async function issuedPermitDecision(world: GraphWorld) {
  const permit = await makeApplication(world.handle.db, world.world, { state: 'issued' })
  const root = await recordAdministrativeDecision(
    world.handle.db,
    world.world.staff,
    { applicationNumber: permit.number, occurredOn: d('2027-03-01'), now: BOARD_FIXTURE_NOW },
    signal,
  )
  if (!root.ok) throw new AppError(ErrorIds.DB_INVARIANT, root.error)
  return { permit, rootId: root.value.nodeId }
}

describe('administrative decisions and issued permits', () => {
  it('zba appeal of an issued building permit holds it', async () => {
    const { permit, rootId } = await issuedPermitDecision(g)
    const appeal = await added(rootId, 'board_appeal', '2027-03-20')
    const [row] = await g.handle.db
      .select()
      .from(applications)
      .where(eq(applications.id, permit.applicationId))
    expect(row?.state).toBe('issued')
    const holds = await activeHolds(g.handle.db, { kind: 'application', id: permit.applicationId })
    expect(holds.map((hold) => hold.holdKind)).toEqual(['nh.appeal_suspension'])
    expect((await nodeOf(g, appeal)).untimely).toBe(false)
  })

  it('an administrative appeal on 2027-04-01 is untimely after a 2027-03-01 decision', async () => {
    const { rootId } = await issuedPermitDecision(g)
    const appeal = await added(rootId, 'board_appeal', '2027-04-01')
    expect((await nodeOf(g, appeal)).untimely).toBe(true)
  })

  it('a reviewer cannot add nodes', async () => {
    const { nodeId } = await zbaDecisionNode(g)
    const result = await addAppealNode(
      g.handle.db,
      g.world.reviewer,
      { parentId: nodeId, kind: 'rehearing_motion', occurredOn: d('2027-05-10') },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(result).toEqual({ ok: false, error: 'forbidden' })
  })
})
