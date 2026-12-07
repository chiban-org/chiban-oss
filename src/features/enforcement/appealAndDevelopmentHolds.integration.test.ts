import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  releaseDevelopmentHoldAction,
  suspendUnderHoldAction,
} from '@/app/(staff)/staff/enforcement/holdActions'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { permitsOnHeldParcel } from '@/features/enforcement/holdPermits'
import { setActivePackForTest } from '@/features/packs/registry'
import { errorCopy } from '@/server/actionRunner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldHelpers, type HoldWorld, holdHelpers, setupHoldWorld } from '@/test/holdFixtures'
import {
  activeHoldKinds,
  clockOf,
  ISSUANCE_BINDINGS,
  issuanceSteps,
  issuedPermitOn,
  permitRow,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_CURE_BOTH_HOLDS, XX_DEVELOPMENT_HOLD } from '@/test/packs/xx/cure'
import { XX_PERMIT_SUSPENSION } from '@/test/packs/xx/suspensionHold'
import { postAction } from '@/test/panelForm'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const VALIDITY = 'xx.bp.validity'
let handle: TestDb
let world: AppLifecycleWorld
let hold: HoldHelpers
let holdWorld: HoldWorld
let held: { holdId: string; findingId: string }
let permit: string
let steps: ReturnType<typeof issuanceSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_CURE_BOTH_HOLDS)
  holdWorld = await setupHoldWorld(handle.db, world, ISSUANCE_BINDINGS)
  hold = holdHelpers(handle.db, holdWorld)
  permit = await issuedPermitOn(handle.db, world)
  held = await hold.heldCase()
  steps = issuanceSteps(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function suspendUnderHold(actedOn: string) {
  const entries = { holdId: held.holdId, applicationId: permit, actedOn }
  return postAction(handle.db, world.staff, suspendUnderHoldAction, entries, at(actedOn))
}

async function releaseHold(releasedOn: string) {
  await markFindingCorrected(
    handle.db,
    world.staff,
    { findingId: held.findingId, correctedOn: '2027-04-02', note: 'Replanted.' },
    signal,
  )
  const entries = { holdId: held.holdId, releasedOn }
  return await postAction(
    handle.db,
    world.staff,
    releaseDevelopmentHoldAction,
    entries,
    at(releasedOn),
  )
}

const uphold = (resolvedOn: string) =>
  steps.resolveAppealForm(permit, { resolvedOn, outcome: 'permit_upheld' })

describe('an appeal hold and a development hold on one permit', () => {
  it('keeps the clock paused while either holds, and tolls by the union of both', async () => {
    const before = (await clockOf(handle.db, permit, VALIDITY)).currentDue as CivilDate
    expect(await steps.recordAppealForm(permit, '2027-04-01')).toMatchObject({ ok: true })
    expect(await suspendUnderHold('2027-04-05')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([
      XX_PERMIT_SUSPENSION,
      XX_DEVELOPMENT_HOLD,
    ])
    expect(await uphold('2027-04-21')).toMatchObject({ ok: true })
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({
      status: 'stopped',
      currentDue: before,
    })
    expect(await releaseHold('2027-05-01')).toMatchObject({ ok: true })
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({
      status: 'running',
      currentDue: addDays(before, 30),
    })
  })

  it('refuses resolving the appeal on or before the day the permit was held under the development hold', async () => {
    await steps.recordAppealForm(permit, '2027-04-01')
    await suspendUnderHold('2027-04-05')
    expect(await uphold('2027-04-05')).toMatchObject({ ok: false, error: errorCopy('before_hold') })
  })

  it('refuses releasing the development hold dated before the appeal it held through was resolved', async () => {
    await steps.recordAppealForm(permit, '2027-04-01')
    await suspendUnderHold('2027-04-05')
    await uphold('2027-04-21')
    expect(await releaseHold('2027-04-15')).toMatchObject({
      ok: false,
      error:
        'The release date cannot be before an appeal on a permit this hold suspends was resolved.',
    })
  })

  it('refuses a suspension under the hold dated before the permit went back into force after an appeal', async () => {
    await steps.recordAppealForm(permit, '2027-04-01')
    await uphold('2027-04-21')
    expect(await suspendUnderHold('2027-04-10')).toMatchObject({
      ok: false,
      error:
        'The date cannot be before the permit last went back into force after an appeal or an earlier hold.',
    })
  })

  it('offers to suspend a permit an appeal holds, but not one this hold already suspends', async () => {
    const offered = async () =>
      (
        await permitsOnHeldParcel(
          handle.db,
          { holdId: held.holdId, parcelId: holdWorld.permit.parcelId },
          signal,
        )
      ).find((p) => p.applicationId === permit)?.suspendable
    expect(await steps.recordAppealForm(permit, '2027-04-01')).toMatchObject({ ok: true })
    expect(await offered()).toBe(true)
    expect(await suspendUnderHold('2027-04-05')).toMatchObject({ ok: true })
    expect(await offered()).toBe(false)
  })

  it('leaves a permit revoked on appeal while held closed when the hold is released', async () => {
    expect(await suspendUnderHold('2027-04-01')).toMatchObject({ ok: true })
    expect(await steps.recordAppealForm(permit, '2027-04-05')).toMatchObject({ ok: true })
    expect(
      await steps.resolveAppealForm(permit, {
        resolvedOn: '2027-04-21',
        outcome: 'permit_revoked',
      }),
    ).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'closed',
      closureReason: 'revoked_on_appeal',
    })
    expect(await releaseHold('2027-05-01')).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'closed',
      closureReason: 'revoked_on_appeal',
    })
  })
})
