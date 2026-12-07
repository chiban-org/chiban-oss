import '@/test/panelForm'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  recordAppealAction,
  resolveAppealAction,
} from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import { addAppealNodeAction } from '@/app/(staff)/staff/boards/hearings/decisionActions'
import { suspendUnderHoldAction } from '@/app/(staff)/staff/enforcement/holdActions'
import { appealNodes, appeals, applications } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { openAppeal } from '@/features/appeals/openAppeal'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { activeHoldKinds, permitRow } from '@/test/issuanceAppealWorld'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { heldShorelandCase, setupMaineAppealWorld } from './appeals.fixtures'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let permit: string

beforeEach(async () => {
  handle = await makeTestDb()
  ;({ world, permit } = await setupMaineAppealWorld(handle.db))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function numberOf(applicationId: string): Promise<string> {
  const [row] = await handle.db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.number ?? ''
}

async function boardAppealOfAdministrativeDecision() {
  const root = await recordAdministrativeDecision(
    handle.db,
    world.staff,
    {
      applicationNumber: await numberOf(permit),
      occurredOn: '2027-04-15' as CivilDate,
      now: at('2027-04-15'),
    },
    signal,
  )
  if (!root.ok) throw new TypeError(root.error)
  const opened = await handle.db.transaction((tx) =>
    openAppeal(
      tx,
      world.staff,
      {
        routeKey: 'me.admin_to_boa',
        parent: { nodeId: root.value.nodeId },
        filedOn: '2027-04-20' as CivilDate,
        appellantName: 'Abutter',
      },
      signal,
      at('2027-04-20'),
    ),
  )
  if (!opened.ok) throw new TypeError(JSON.stringify(opened.error))
  return opened.value
}

describe('Maine appeal cases', () => {
  it('records the board decision on an appeal from the node form as an approval', async () => {
    const opened = await boardAppealOfAdministrativeDecision()
    const entries = {
      parentId: opened.nodeId ?? '',
      kind: 'appeals_decision',
      outcome: 'approved',
      linked: 'no',
      occurredOn: '2027-05-06',
    }
    const posted = await postAction(
      handle.db,
      world.staff,
      addAppealNodeAction,
      entries,
      at('2027-05-06'),
    )
    expect(posted, JSON.stringify(posted)).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ state: appeals.state, lifecycleKey: appeals.lifecycleKey })
      .from(appeals)
      .where(eq(appeals.id, opened.appealId))
    expect(row).toEqual({ state: 'decided', lifecycleKey: 'me.board_appeal' })
    const nodes = await handle.db
      .select({ outcome: appealNodes.outcome })
      .from(appealNodes)
      .where(eq(appealNodes.kind, 'appeals_decision'))
    expect(nodes).toEqual([{ outcome: 'approved' }])
  })

  it('revokes a permit held by a development hold when its appeal succeeds', async () => {
    const held = await heldShorelandCase(handle.db, world)
    const suspend = { holdId: held.holdId, applicationId: permit, actedOn: '2027-04-01' }
    expect(
      await postAction(handle.db, world.staff, suspendUnderHoldAction, suspend, at('2027-04-01')),
    ).toMatchObject({ ok: true })
    const filed = { applicationId: permit, filedOn: '2027-04-05', appellantName: 'A. Neighbour' }
    expect(
      await postAction(handle.db, world.staff, recordAppealAction, filed, at('2027-04-05')),
    ).toMatchObject({ ok: true })
    const resolved = { applicationId: permit, resolvedOn: '2027-04-21', outcome: 'permit_revoked' }
    const posted = await postAction(
      handle.db,
      world.staff,
      resolveAppealAction,
      resolved,
      at('2027-04-21'),
    )
    expect(posted, JSON.stringify(posted)).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      stateCategory: 'closed_approved',
      closureReason: 'revoked_on_appeal',
    })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
  })
})
