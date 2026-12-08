import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  releaseDevelopmentHoldAction,
  revokeUnderHoldAction,
  suspendUnderHoldAction,
} from '@/app/(staff)/staff/enforcement/holdActions'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { permitsOnHeldParcel } from '@/features/enforcement/holdPermits'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { developmentCaseHoldsOf, holdAuditActionsOf, lastMoveOf } from '@/test/developmentHoldFolds'
import { type HoldWorld, holdHelpers, setupHoldWorld } from '@/test/holdFixtures'
import {
  activeHoldKinds,
  ISSUANCE_BINDINGS,
  issuanceSteps,
  issuedPermitOn,
  permitRow,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_CURE_BOTH_HOLDS, XX_DEVELOPMENT_HOLD } from '@/test/packs/xx/cure'
import { postAction } from '@/test/panelForm'

const signal = new AbortController().signal
const NOT_ISSUED = 'Only an issued permit can be suspended or revoked under the hold.'
const BEFORE_SUSPENSION = 'The date cannot be before the permit was suspended under the hold.'
const BEFORE_APPEAL =
  'The release date cannot be before an appeal on a permit this hold suspends was resolved.'
const SECOND_SUSPENSION = { ok: false, error: NOT_ISSUED }
const RELEASE_BEFORE_SUSPENSION = {
  ok: false,
  error: BEFORE_SUSPENSION,
  fieldErrors: { releasedOn: BEFORE_SUSPENSION },
}
const REVOKE_BEFORE_SUSPENSION = {
  ok: false,
  error: BEFORE_SUSPENSION,
  fieldErrors: { actedOn: BEFORE_SUSPENSION },
}
const REVOKE_APPEAL_ONLY = { ok: false, error: NOT_ISSUED }
const RELEASE_BEFORE_REVOKING_APPEAL = {
  ok: false,
  error: BEFORE_APPEAL,
  fieldErrors: { releasedOn: BEFORE_APPEAL },
}
let handle: TestDb
let world: AppLifecycleWorld
let holdWorld: HoldWorld
let held: { holdId: string; findingId: string }
let permit: string
let steps: ReturnType<typeof issuanceSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_CURE_BOTH_HOLDS)
  holdWorld = await setupHoldWorld(handle.db, world, ISSUANCE_BINDINGS)
  permit = await issuedPermitOn(handle.db, world)
  held = await holdHelpers(handle.db, holdWorld).heldCase()
  steps = issuanceSteps(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function actOn(action: typeof suspendUnderHoldAction, actedOn: string, applicationId = permit) {
  const entries = { holdId: held.holdId, applicationId, actedOn }
  return postAction(handle.db, world.staff, action, entries, at(actedOn))
}

async function release(releasedOn: string, now = releasedOn) {
  await markFindingCorrected(
    handle.db,
    world.staff,
    { findingId: held.findingId, correctedOn: '2027-04-02', note: 'Replanted.' },
    signal,
  )
  const entries = { holdId: held.holdId, releasedOn }
  return await postAction(handle.db, world.staff, releaseDevelopmentHoldAction, entries, at(now))
}

async function offered() {
  const listed = await permitsOnHeldParcel(
    handle.db,
    { holdId: held.holdId, parcelId: holdWorld.permit.parcelId },
    signal,
  )
  return listed.filter((p) => p.applicationId === permit)
}

describe('suspending under a hold, then releasing it', () => {
  it('places and releases the development case hold, with the same audit and listing', async () => {
    expect(await offered()).toEqual([
      expect.objectContaining({ suspended: false, action: null, suspendable: true }),
    ])
    expect(await actOn(suspendUnderHoldAction, '2027-04-01')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_DEVELOPMENT_HOLD])
    expect(await offered()).toEqual([
      expect.objectContaining({ suspended: true, action: 'suspended', suspendable: false }),
    ])
    expect(await actOn(suspendUnderHoldAction, '2027-04-02')).toMatchObject({ ok: false })
    expect(await release('2027-04-11')).toMatchObject({ ok: true })
    expect(await developmentCaseHoldsOf(handle.db, permit)).toEqual([
      {
        holdKind: XX_DEVELOPMENT_HOLD,
        sourceId: held.holdId,
        placedOn: '2027-04-01',
        releasedOn: '2027-04-11',
        releaseSource: `development_hold:${held.holdId}`,
      },
    ])
    expect(await holdAuditActionsOf(handle.db, permit)).toEqual(['application.hold_suspended'])
    expect(await permitRow(handle.db, permit)).toMatchObject({ state: 'issued' })
  })

  it('refuses a second suspension under the same hold', async () => {
    await actOn(suspendUnderHoldAction, '2027-04-01')
    expect(await actOn(suspendUnderHoldAction, '2027-04-02')).toEqual(SECOND_SUSPENSION)
  })

  it('refuses a release dated before a suspension under the hold', async () => {
    await actOn(suspendUnderHoldAction, '2027-04-10')
    expect(await release('2027-04-05', '2027-04-11')).toEqual(RELEASE_BEFORE_SUSPENSION)
  })
})

describe('revoking under a hold', () => {
  it('revokes a permit it suspended by the revoke move, ending the case hold, and release leaves it closed', async () => {
    await actOn(suspendUnderHoldAction, '2027-04-01')
    expect(await actOn(revokeUnderHoldAction, '2027-04-20')).toMatchObject({ ok: true })
    expect(await lastMoveOf(handle.db, permit)).toEqual({
      transitionKey: 'revoke',
      effectiveOn: '2027-04-20',
    })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'closed',
      closureReason: 'revoked_under_hold',
    })
    expect(await developmentCaseHoldsOf(handle.db, permit)).toEqual([
      expect.objectContaining({ releasedOn: '2027-04-20', releaseSource: 'terminal' }),
    ])
    expect(await release('2027-04-21')).toMatchObject({ ok: true })
    expect(await developmentCaseHoldsOf(handle.db, permit)).toEqual([
      expect.objectContaining({ releasedOn: '2027-04-20', releaseSource: 'terminal' }),
    ])
    expect(await holdAuditActionsOf(handle.db, permit)).toEqual([
      'application.hold_suspended',
      'application.hold_revoked',
    ])
  })

  it('refuses a revocation dated before the suspension', async () => {
    await actOn(suspendUnderHoldAction, '2027-04-10')
    expect(await actOn(revokeUnderHoldAction, '2027-04-05')).toEqual(REVOKE_BEFORE_SUSPENSION)
  })

  it('refuses to revoke a permit only an appeal suspends', async () => {
    expect(await steps.recordAppealForm(permit, '2027-04-01')).toMatchObject({ ok: true })
    expect(await actOn(revokeUnderHoldAction, '2027-04-05')).toEqual(REVOKE_APPEAL_ONLY)
  })

  it('revokes an issued permit it never suspended', async () => {
    expect(await actOn(revokeUnderHoldAction, '2027-04-05')).toMatchObject({ ok: true })
    expect(await developmentCaseHoldsOf(handle.db, permit)).toEqual([])
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'closed',
      closureReason: 'revoked_under_hold',
    })
  })
})

describe('a permit the hold suspended that an appeal then revoked', () => {
  it('still refuses a release dated before the appeal was resolved', async () => {
    await actOn(suspendUnderHoldAction, '2027-04-01')
    await steps.recordAppealForm(permit, '2027-04-05')
    await steps.resolveAppealForm(permit, { resolvedOn: '2027-04-21', outcome: 'permit_revoked' })
    expect(await release('2027-04-15', '2027-04-22')).toEqual(RELEASE_BEFORE_REVOKING_APPEAL)
  })

  it('still refuses a release dated before the suspension', async () => {
    await steps.recordAppealForm(permit, '2027-04-01')
    await actOn(suspendUnderHoldAction, '2027-04-10')
    await steps.resolveAppealForm(permit, { resolvedOn: '2027-04-21', outcome: 'permit_revoked' })
    expect(await release('2027-04-05', '2027-04-22')).toEqual(RELEASE_BEFORE_SUSPENSION)
  })
})
