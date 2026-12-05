import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes } from '@/db/schema'
import { addAppealNode } from '@/features/appeals/graph'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function firedApproval(): Promise<{ app: string; nodeId: string }> {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await runDaily(handle.db, '2027-06-09')
  await recordTransmittal(
    handle.db,
    world.staff,
    { applicationId: app, transmittedOn: d('2027-03-20') },
    signal,
    at('2027-06-13'),
  )
  const [node] = await handle.db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, app))
  return { app, nodeId: node?.id ?? '' }
}

function councilDenial(applicationId: string) {
  return recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId,
      votedOn: d('2027-05-29'),
      result: 'denied',
      path: 'commission_record',
      conditions: [],
      findings: 'Traffic.',
      planFinding: null,
      votesYes: 4,
      votesNo: 3,
      bodySize: 7,
    },
    signal,
    at('2027-06-13'),
  )
}

describe('a court petition filed while a council vote supersedes the fired outcome', () => {
  it('never leaves a petition behind a deleted decision', async () => {
    const { app, nodeId } = await firedApproval()
    let superseded: Awaited<ReturnType<typeof councilDenial>> | null = null
    const paused = pausedAfterFirstRead(handle.db, appealNodes, async () => {
      superseded = await councilDenial(app)
    })
    const filed = await addAppealNode(
      paused,
      world.staff,
      { parentId: nodeId, kind: 'court_petition', occurredOn: d('2027-06-12') },
      signal,
      at('2027-06-13'),
    )
    expect(superseded).toMatchObject({ ok: true })
    expect(filed.ok ? null : filed.error).toBe('not_found')
    const nodes = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.applicationId, app))
    const ids = new Set(nodes.map((n) => n.id))
    expect(nodes.filter((n) => n.parentId !== null && !ids.has(n.parentId))).toEqual([])
  })

  it('refuses a node whose parent does not exist', async () => {
    const { app } = await firedApproval()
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
