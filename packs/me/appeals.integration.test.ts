import '@/test/panelForm'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  recordAppealAction,
  resolveAppealAction,
} from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import { addAppealNodeAction } from '@/app/(staff)/staff/boards/hearings/decisionActions'
import {
  releaseDevelopmentHoldAction,
  suspendUnderHoldAction,
} from '@/app/(staff)/staff/enforcement/holdActions'
import { appealNodes, appeals } from '@/db/schema'
import { acceptsIssuanceAppeal } from '@/features/appeals/appeals'
import { openAppeal } from '@/features/appeals/openAppeal'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { setActivePackForTest } from '@/features/packs/registry'
import { errorCopy } from '@/server/actionRunner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { setupBoardWorld } from '@/test/boardFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { addAgentParty } from '@/test/deliveryFixtures'
import { activeHoldKinds, clockOf, permitRow } from '@/test/issuanceAppealWorld'
import {
  BOA_MEETINGS,
  decidedBoa,
  publishBoardOfAppealsTypes,
} from '@/test/maineBoardOfAppealsFixtures'
import { postAction } from '@/test/panelForm'
import { addDays, type CivilDate } from '@/types/civilDate'
import { heldShorelandCase } from './appeals.fixtures'
import { ME_PACK } from './index'

const signal = new AbortController().signal
const EXPIRATION = 'town.bp.expiration'
let handle: TestDb
let world: AppLifecycleWorld
let permit: string
let held: { holdId: string; findingId: string }

beforeEach(async () => {
  handle = await makeTestDb()
  world = {
    ...(await setupBoardWorld(handle.db, { zbaMeetings: BOA_MEETINGS })),
    reviewPanelId: '',
  }
  setActivePackForTest(ME_PACK)
  await publishBoardOfAppealsTypes(handle.db, world)
  await addAgentParty(handle.db, world)
  permit = await issuedPermit()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const PERMIT_TYPE = 'MBI'

async function publishPermitType() {
  const classification = ME_PACK.manifest.classifications.find(
    (c) => c.key === 'me.building_permit',
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    PERMIT_TYPE,
    appTypeBody({
      key: PERMIT_TYPE,
      prefix: PERMIT_TYPE,
      classification: 'me.building_permit',
      bindings: classification?.mandatoryRuleKeys ?? [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

async function issuedPermit(): Promise<string> {
  await publishPermitType()
  const made = await makeApplication(handle.db, world, {}, at('2027-02-15'), PERMIT_TYPE)
  await fileApplication(handle.db, world, made.applicationId, '2027-02-15')
  const mover = applicationMover(handle.db, world)
  const steps = [
    { purpose: 'complete', on: '2027-02-17' },
    { purpose: 'decide', on: '2027-02-24', outcome: 'approved' },
    { purpose: 'issue', on: '2027-03-01' },
  ] as const
  for (const { on, ...request } of steps) {
    const moved = await mover.move(made.applicationId, world.staff, request, on)
    expect(moved, JSON.stringify(moved)).toMatchObject({ ok: true })
  }
  return made.applicationId
}

function suspendUnderHoldForm(applicationId: string, actedOn: string) {
  const entries = { holdId: held.holdId, applicationId, actedOn }
  return postAction(handle.db, world.staff, suspendUnderHoldAction, entries, at(actedOn))
}

async function reinstateForm(releasedOn: string) {
  const corrected = await markFindingCorrected(
    handle.db,
    world.staff,
    { findingId: held.findingId, correctedOn: releasedOn, note: 'Replanted.' },
    signal,
  )
  expect(corrected.ok).toBe(true)
  const entries = { holdId: held.holdId, releasedOn }
  return await postAction(
    handle.db,
    world.staff,
    releaseDevelopmentHoldAction,
    entries,
    at(releasedOn),
  )
}

function recordAppealForm(filedOn: string, now: Date = at(filedOn)) {
  const entries = { applicationId: permit, filedOn, appellantName: 'A. Neighbour' }
  return postAction(handle.db, world.staff, recordAppealAction, entries, now)
}

async function decisionNodeOf(applicationId: string): Promise<string> {
  const [node] = await handle.db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(
      and(eq(appealNodes.applicationId, applicationId), eq(appealNodes.kind, 'appeals_decision')),
    )
  return node?.id ?? ''
}

async function openMe(routeKey: string, parentNodeId: string, filedOn: string) {
  return await handle.db.transaction((tx) =>
    openAppeal(
      tx,
      world.staff,
      {
        routeKey,
        parent: { nodeId: parentNodeId },
        filedOn: filedOn as CivilDate,
        appellantName: 'Abutter',
      },
      signal,
      at(filedOn),
    ),
  )
}

describe('a Maine permit under a development hold', () => {
  beforeEach(async () => {
    held = await heldShorelandCase(handle.db, world)
  })

  it('suspends a permit under a development hold by a case hold that admits appeals', async () => {
    expect(await suspendUnderHoldForm(permit, '2027-04-01')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual(['me.development_hold'])
    expect(await permitRow(handle.db, permit)).toMatchObject({ state: 'issued' })
    const app = { id: permit, stateCategory: 'active' as const }
    expect(await acceptsIssuanceAppeal(handle.db, app, signal)).toBe(true)
  })

  it('reinstating releases the hold and tolls the exercise clock', async () => {
    const before = (await clockOf(handle.db, permit, EXPIRATION)).currentDue as CivilDate
    await suspendUnderHoldForm(permit, '2027-04-01')
    expect(await reinstateForm('2027-04-11')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await clockOf(handle.db, permit, EXPIRATION)).toMatchObject({
      status: 'running',
      currentDue: addDays(before, 10),
    })
  })

  it('refuses an appeal filed during an ended development hold', async () => {
    await suspendUnderHoldForm(permit, '2027-04-01')
    await reinstateForm('2027-04-11')
    expect(await recordAppealForm('2027-04-05', at('2027-04-12'))).toMatchObject({
      ok: false,
      error: errorCopy('filed_during_hold'),
    })
  })
})

describe('Maine appeals as appeal cases', () => {
  it('opens an issuance appeal as a board appeal and revokes the permit on overturn', async () => {
    expect(await recordAppealForm('2027-04-01')).toMatchObject({ ok: true })
    const [row] = await handle.db.select().from(appeals).where(eq(appeals.applicationId, permit))
    expect(row).toMatchObject({ lifecycleKey: 'me.board_appeal', routeKey: 'me.issuance_appeal' })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    const resolved = { applicationId: permit, resolvedOn: '2027-04-21', outcome: 'permit_revoked' }
    expect(
      await postAction(handle.db, world.staff, resolveAppealAction, resolved, at('2027-04-21')),
    ).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      stateCategory: 'closed_approved',
      closureReason: 'revoked_on_appeal',
    })
  })

  it('runs a reconsideration and its court window on the Maine routes', async () => {
    const variance = await decidedBoa(handle.db, world)
    const opened = await openMe(
      'me.boa_reconsideration',
      await decisionNodeOf(variance.applicationId),
      '2027-04-20',
    )
    if (!opened.ok) throw new TypeError(JSON.stringify(opened.error))
    const entries = {
      parentId: opened.value.nodeId ?? '',
      kind: 'rehearing_outcome',
      outcome: 'denied',
      linked: 'no',
      occurredOn: '2027-05-05',
    }
    const posted = await postAction(
      handle.db,
      world.staff,
      addAppealNodeAction,
      entries,
      at('2027-05-05'),
    )
    expect(posted, JSON.stringify(posted)).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ state: appeals.state })
      .from(appeals)
      .where(eq(appeals.id, opened.value.appealId))
    expect(row).toEqual({ state: 'reconsideration_refused' })
    expect(await clockOf(handle.db, variance.applicationId, 'me.appeal.boa_court')).toMatchObject({
      status: 'running',
    })
  })
})
