import '@/test/panelForm'
import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  releaseDevelopmentHoldAction,
  revokeUnderHoldAction,
  suspendUnderHoldAction,
} from '@/app/(staff)/staff/enforcement/holdActions'
import type { Tx } from '@/db/client'
import { acceptsIssuanceAppeal } from '@/features/appeals/appeals'
import { loadApplicationContext } from '@/features/applications/context'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { errorCopy } from '@/server/actionRunner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldHelpers, holdHelpers, setupHoldWorld } from '@/test/holdFixtures'
import {
  activeHoldKinds,
  adjustmentsOf,
  clockOf,
  issuanceSteps,
  issuedPermitOn,
  permitRow,
  permitRowIsFree,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_CURE_CASE_HOLDS, XX_DEVELOPMENT_HOLD } from '@/test/packs/xx/cure'
import { postAction } from '@/test/panelForm'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const VALIDITY = 'xx.bp.validity'
const BINDINGS = ['xx.bp.decision', 'xx.bp.validity']
let handle: TestDb
let world: AppLifecycleWorld
let hold: HoldHelpers
let held: { holdId: string; findingId: string }
let permit: string
let other: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_CURE_CASE_HOLDS, BINDINGS)
  hold = holdHelpers(handle.db, await setupHoldWorld(handle.db, world, BINDINGS))
  permit = await issuedPermitOn(handle.db, world)
  other = await issuedPermitOn(handle.db, world)
  held = await hold.heldCase()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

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

async function lockPermit(tx: Tx, id: string) {
  await tx.execute(sql`select id from applications where id = ${id} for update`)
}

async function waitsForClosure(running: () => Promise<unknown>, permits: string[]) {
  const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
  const result = running()
  const waited = await blockedOrSettled(handle.db, result)
  const free = await Promise.all(permits.map((p) => permitRowIsFree(handle.db, p)))
  await closure.commit()
  return { result: await result, waited, free }
}

describe('a development hold on a pack that suspends by case holds', () => {
  it('suspends a permit under a development hold by a case hold that admits appeals', async () => {
    expect(await suspendUnderHoldForm(permit, '2027-04-01')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_DEVELOPMENT_HOLD])
    const app = await loadApplicationContext(handle.db, permit, signal)
    expect(app !== null && (await acceptsIssuanceAppeal(handle.db, app, signal))).toBe(true)
  })

  it('reinstating releases the hold and tolls the exercise clock', async () => {
    const before = (await clockOf(handle.db, permit, VALIDITY)).currentDue as CivilDate
    await suspendUnderHoldForm(permit, '2027-04-01')
    expect(await reinstateForm('2027-04-11')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({
      status: 'running',
      currentDue: addDays(before, 10),
    })
  })

  it('refuses an appeal filed during an ended development hold', async () => {
    await suspendUnderHoldForm(permit, '2027-04-01')
    await reinstateForm('2027-04-11')
    const steps = issuanceSteps(handle.db, world)
    expect(await steps.recordAppealForm(permit, '2027-04-05', at('2027-04-12'))).toMatchObject({
      ok: false,
      error: errorCopy('filed_during_hold'),
    })
  })

  it('refuses an appeal dated after issuance but before a hold that has since ended', async () => {
    await suspendUnderHoldForm(permit, '2027-04-01')
    await reinstateForm('2027-04-11')
    const steps = issuanceSteps(handle.db, world)
    expect(await steps.recordAppealForm(permit, '2027-03-25', at('2027-04-12'))).toMatchObject({
      ok: false,
      error: errorCopy('before_reinstatement'),
    })
  })

  it('revokes a held permit by its revoke move, ending the hold without tolling', async () => {
    await suspendUnderHoldForm(permit, '2027-04-01')
    const entries = { holdId: held.holdId, applicationId: permit, actedOn: '2027-04-08' }
    expect(
      await postAction(handle.db, world.staff, revokeUnderHoldAction, entries, at('2027-04-08')),
    ).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      stateCategory: 'closed_approved',
      closureReason: 'revoked_under_hold',
    })
    const moves = await caseTransitionsFor(handle.db, { kind: 'application', id: permit })
    expect(moves.at(-1)?.transitionKey).toBe('revoke')
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await adjustmentsOf(handle.db, permit, VALIDITY)).toEqual([])
  })

  it('waits for an office closure edit before it locks the permit when suspending under a hold', async () => {
    const { result, waited, free } = await waitsForClosure(
      () => suspendUnderHoldForm(permit, '2027-04-01'),
      [permit],
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: [true] })
  })

  it('waits for an office closure edit before it locks the permit when the hold is released', async () => {
    await suspendUnderHoldForm(permit, '2027-04-01')
    const { result, waited, free } = await waitsForClosure(
      () => reinstateForm('2027-04-11'),
      [permit],
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: [true] })
  })

  it('locks the permits it reinstates in id order', async () => {
    const [lower, higher] = [permit, other].sort()
    await suspendUnderHoldForm(higher ?? '', '2027-04-01')
    await suspendUnderHoldForm(lower ?? '', '2027-04-01')
    const holder = await holdOpen(handle.db, (tx) => lockPermit(tx, higher ?? ''))
    const running = reinstateForm('2027-04-11')
    const waited = await blockedOrSettled(handle.db, running)
    const lowerFree = await permitRowIsFree(handle.db, lower ?? '')
    await holder.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, lowerFree }).toEqual({ waited: 'blocked', lowerFree: false })
  })
})
