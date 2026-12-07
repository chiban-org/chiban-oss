import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes } from '@/db/schema'
import { recordCourtRuling } from '@/features/appeals/courtRuling'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { filePetition, firedCase, firedNodeId } from '@/test/mapAmendmentFired'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { lateDenial } from '@/test/mapAmendmentMoves'
import { approvalAssessmentTotals } from '@/test/mapAmendmentReads'
import { at } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error
const denial = (app: string, now = at('2027-06-13')) =>
  lateDenial(handle.db, world, app, '2027-05-29', now)

async function orphanNodes(app: string) {
  const nodes = await handle.db.select().from(appealNodes).where(eq(appealNodes.applicationId, app))
  const ids = new Set(nodes.map((n) => n.id))
  return nodes.filter((n) => n.parentId !== null && !ids.has(n.parentId))
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a court petition filed against the fired outcome while a late council vote is entered', () => {
  it('refuses a timely council vote while a court petition targets the fired outcome, naming it, and reverses nothing', async () => {
    const app = await firedCase(handle.db, world)
    const nodeId = await firedNodeId(handle.db, app)
    expect((await filePetition(handle.db, world, nodeId)).ok).toBe(true)
    expect(errorOf(await denial(app))).toBe('condition_unmet')
    const blocked = await blockedMoves(
      handle.db,
      { kind: 'application', id: app },
      world.staff,
      signal,
      at('2027-06-13'),
    )
    expect(blocked.find((m) => m.transitionKey === 'final_action_late')?.reasons).toEqual([
      'Court petition open against Recommendation final by operation of law.',
    ])
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
    expect(await approvalAssessmentTotals(handle.db, app)).toEqual([0])
  })

  it('supersedes with the same vote once no petition is open', async () => {
    const app = await firedCase(handle.db, world)
    const filed = await filePetition(handle.db, world, await firedNodeId(handle.db, app))
    if (!filed.ok) throw new Error(`petition: ${filed.error}`)
    const ruled = await recordCourtRuling(
      handle.db,
      world.staff,
      { petitionId: filed.value.nodeId, ruledOn: d('2027-06-20'), outcome: 'dismissed' },
      signal,
      at('2027-06-20'),
    )
    expect(ruled.ok).toBe(true)
    expect((await denial(app, at('2027-06-21'))).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'denied',
      stateCategory: 'closed_denied',
    })
  })

  it('never leaves a petition behind a retired decision', async () => {
    const app = await firedCase(handle.db, world)
    const nodeId = await firedNodeId(handle.db, app)
    let superseded: Awaited<ReturnType<typeof denial>> | null = null
    const paused = pausedAfterFirstRead(handle.db, appealNodes, async () => {
      superseded = await denial(app)
    })
    const filed = await filePetition(paused, world, nodeId)
    expect(superseded).toMatchObject({ ok: true })
    expect(filed.ok ? null : filed.error).toBe('route_not_allowed')
    expect(await orphanNodes(app)).toEqual([])
  })

  it('refuses a node whose parent does not exist', async () => {
    const app = await firedCase(handle.db, world)
    await expectDbError(
      handle.db.insert(appealNodes).values({
        kind: 'court_petition',
        applicationId: app,
        parentId: '00000000-0000-4000-8000-000000000000',
        occurredOn: '2027-06-12',
        createdBy: world.staff.userId,
      }),
      /appeal_nodes_parent_id_appeal_nodes_id_fk/,
    )
  })
})
