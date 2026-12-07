import { eq } from 'drizzle-orm'
import { afterEach, beforeEach } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes, clocks } from '@/db/schema'
import { addAppealNode } from '@/features/appeals/graph'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recordDecision } from '@/features/decisions/recordDecision'
import type { ObjectStore } from '@/features/storage/objectStore'
import { BOARD_FIXTURE_NOW, type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { decidedZba, FIXTURE_VOTES, heldPbHearing } from '@/test/hearingFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

export const signal = new AbortController().signal
export const d = (s: string) => s as CivilDate

export interface GraphWorld {
  handle: TestDb
  world: BoardWorld
  store: ObjectStore
}

export function useGraphWorld(makeDb: () => Promise<TestDb>): GraphWorld {
  const g = {} as GraphWorld
  beforeEach(async () => {
    g.handle = await makeDb()
    g.world = await setupBoardWorld(g.handle.db, { zbaMeetings: ['2027-04-15'] })
    g.store = (await makeTestStore()).store
  })
  afterEach(async () => {
    await g.handle.drop()
  })
  return g
}

export async function nodesOf(g: GraphWorld, applicationId: string) {
  return await g.handle.db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
}

export async function nodeOf(g: GraphWorld, id: string) {
  const [row] = await g.handle.db.select().from(appealNodes).where(eq(appealNodes.id, id))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no node')
  return row
}

export async function clocksOf(g: GraphWorld, applicationId: string) {
  return await g.handle.db.select().from(clocks).where(clocksOfApplication(applicationId))
}

export async function zbaDecisionNode(g: GraphWorld) {
  const made = await decidedZba(g.handle.db, g.world, g.store, { documents: false })
  const [node] = (await nodesOf(g, made.applicationId)).filter((n) => n.kind === 'appeals_decision')
  if (node === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no appeals_decision node')
  return { ...made, nodeId: node.id }
}

export async function pbDecision(g: GraphWorld) {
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
  const [node] = await nodesOf(g, held.applicationId)
  return { ...held, nodeId: node?.id ?? '' }
}

type NodeKind = Parameters<typeof addAppealNode>[2]['kind']
type Extra = Partial<Parameters<typeof addAppealNode>[2]>

export function graphSteps(g: GraphWorld) {
  async function add(parentId: string, kind: NodeKind, occurredOn: string, extra: Extra = {}) {
    return await addAppealNode(
      g.handle.db,
      g.world.staff,
      { parentId, kind, occurredOn: d(occurredOn), ...extra },
      signal,
      BOARD_FIXTURE_NOW,
    )
  }
  async function added(
    parentId: string,
    kind: NodeKind,
    occurredOn: string,
    extra: Extra = {},
  ): Promise<string> {
    const result = await add(parentId, kind, occurredOn, extra)
    if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
    return result.value.nodeId
  }
  return { add, added }
}
