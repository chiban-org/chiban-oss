import '@/test/panelForm'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  recordAppealAction,
  resolveAppealAction,
} from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import { addAppealNodeAction } from '@/app/(staff)/staff/boards/hearings/decisionActions'
import { suspendUnderHoldAction } from '@/app/(staff)/staff/enforcement/holdActions'
import { appealNodes, appeals, applications, clocks } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { recordAppeal, resolveAppeal } from '@/features/appeals/appeals'
import { openAppeal } from '@/features/appeals/openAppeal'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { suspendPermitUnderHold } from '@/features/enforcement/holdPermits'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { activeHoldKinds, permitRow } from '@/test/issuanceAppealWorld'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { BOA_ADMIN_TYPE } from '@/test/maineBoardOfAppealsFixtures'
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

async function boardAppealOfAdministrativeDecision(heardAsApplicationId?: string) {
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
        ...(heardAsApplicationId === undefined ? {} : { heardAsApplicationId }),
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

describe('the board decision on an administrative appeal heard as a Board of Appeals application', () => {
  it.each([
    'approved',
    'denied',
  ])('starts the reconsideration and court windows on the heard-as application when the board decides %s', async (outcome) => {
    const heardAs = (await makeApplication(handle.db, world, {}, at('2027-04-18'), BOA_ADMIN_TYPE))
      .applicationId
    const opened = await boardAppealOfAdministrativeDecision(heardAs)
    const entries = {
      parentId: opened.nodeId ?? '',
      kind: 'appeals_decision',
      outcome,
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
    const windows = (await handle.db.select().from(clocks).where(clocksOfApplication(heardAs)))
      .filter((c) => c.ruleKey.startsWith('me.appeal.boa_'))
      .map((c) => `${c.ruleKey} ${c.startDate} ${c.status}`)
      .sort()
    expect(windows).toEqual([
      'me.appeal.boa_court 2027-05-06 running',
      'me.appeal.boa_reconsideration 2027-05-06 running',
    ])
  })
})

describe('the filing date of a second appeal on a Maine permit', () => {
  const file = (filedOn: string, now: string) =>
    recordAppeal(
      handle.db,
      world.staff,
      { applicationId: permit, filedOn: filedOn as CivilDate, appellantName: 'Abutter' },
      signal,
      { now: at(now) },
    )

  it('refuses a filing dated before an earlier appeal on the permit was upheld', async () => {
    expect(await file('2027-05-01', '2027-05-01')).toEqual({ ok: true, value: undefined })
    const upheld = await resolveAppeal(
      handle.db,
      world.staff,
      { applicationId: permit, resolvedOn: '2027-05-20' as CivilDate, outcome: 'permit_upheld' },
      signal,
      at('2027-05-20'),
    )
    expect(upheld).toEqual({ ok: true, value: undefined })
    expect(await file('2027-05-15', '2027-05-25')).toEqual({
      ok: false,
      error: 'before_reinstatement',
    })
    expect(await file('2027-05-20', '2027-05-25')).toEqual({ ok: true, value: undefined })
  })
})

describe('resolving a Maine appeal while enforcement suspends the permit', () => {
  it('waits for the suspension to commit and then refuses a resolution dated before it', async () => {
    const held = await heldShorelandCase(handle.db, world)
    const filed = { applicationId: permit, filedOn: '2027-04-05' as CivilDate, appellantName: 'A' }
    expect(
      await recordAppeal(handle.db, world.staff, filed, signal, { now: at('2027-04-05') }),
    ).toEqual({ ok: true, value: undefined })
    const gate = heldBeforeCommit(handle.db)
    const suspending = suspendPermitUnderHold(
      gate.db,
      world.staff,
      { holdId: held.holdId, applicationId: permit, actedOn: '2027-04-15' as CivilDate },
      signal,
    )
    await gate.written
    const resolving = resolveAppeal(
      handle.db,
      world.staff,
      { applicationId: permit, resolvedOn: '2027-04-12' as CivilDate, outcome: 'permit_upheld' },
      signal,
      at('2027-04-20'),
    )
    const waited = await blockedOrSettled(handle.db, resolving)
    gate.commit()
    expect(await suspending).toEqual({ ok: true, value: undefined })
    expect(await resolving).toEqual({ ok: false, error: 'before_hold' })
    expect(waited).toBe('blocked')
  })
})
