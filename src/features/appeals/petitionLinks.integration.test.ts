import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import type { CivilDate } from '@/types/civilDate'
import { recordCourtRuling } from './courtRuling'
import { addAppealNode } from './graph'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let world: LifecycleWorld
let app: CaseRef
let nodeId: string
let moveId: string
const steps = () => hookSteps(handle.db, world)

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
  const fired = await steps().firedGrant('2027-06-08')
  app = fired.ref
  nodeId = fired.nodeId
  moveId = fired.moveId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function petition(on: string) {
  const added = await addAppealNode(
    handle.db,
    world.staff,
    { parentId: nodeId, kind: 'court_petition', occurredOn: d(on) },
    signal,
    at('2027-06-13'),
  )
  return added.ok ? added.value.nodeId : ''
}

describe('decision nodes and petition links', () => {
  it('writes the decision node with its move id', async () => {
    const [node] = await handle.db.select().from(appealNodes).where(eq(appealNodes.id, nodeId))
    expect(node).toMatchObject({
      kind: 'planning_decision',
      occurredOn: '2027-06-08',
      caseTransitionId: moveId,
      createdBy: null,
    })
  })

  it('links a court petition to the move that wrote its parent node', async () => {
    await petition('2027-06-12')
    expect(await linksOf(handle.db, app)).toEqual([
      expect.objectContaining({
        linkKind: 'court_petition',
        targetTransitionId: moveId,
        endedOn: null,
      }),
    ])
  })

  it('ends the link with the ruling', async () => {
    const petitionId = await petition('2027-06-12')
    await recordCourtRuling(
      handle.db,
      world.staff,
      { petitionId, ruledOn: d('2027-07-01'), outcome: 'dismissed' },
      signal,
      at('2027-07-01'),
    )
    expect(await linksOf(handle.db, app)).toEqual([
      expect.objectContaining({ endedOn: '2027-07-01' }),
    ])
  })
})
