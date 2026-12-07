import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { errorCopy } from '@/server/actionRunner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { bookScheduledSlot } from '@/test/inspectionSlots'
import {
  activeHoldKinds,
  adjustmentsOf,
  appealCasesOf,
  blockedReasons,
  clockOf,
  inspectionStatuses,
  issuanceSteps,
  issuedPermitOn,
  permitRow,
  permitRowIsFree,
  setupIssuanceWorld,
  staffStatusLabel,
} from '@/test/issuanceAppealWorld'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_APPEAL_OPEN_TEXT, XX_ISSUANCE_HOLD } from '@/test/packs/xx/issuanceAppealHold'
import { XX_PERMIT_SUSPENSION } from '@/test/packs/xx/suspensionHold'
import { postAction, postMoveForm } from '@/test/panelForm'
import { addDays, type CivilDate } from '@/types/civilDate'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const signal = new AbortController().signal
const VALIDITY = 'xx.bp.validity'
let handle: TestDb
let world: AppLifecycleWorld
let permit: string
let steps: ReturnType<typeof issuanceSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_ISSUANCE_HOLD)
  permit = await issuedPermitOn(handle.db, world)
  steps = issuanceSteps(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const record = (filedOn: string) => steps.recordAppealForm(permit, filedOn)
const resolve = (resolvedOn: string, outcome: 'permit_upheld' | 'permit_revoked') =>
  steps.resolveAppealForm(permit, { resolvedOn, outcome })
const dueOf = async () => (await clockOf(handle.db, permit, VALIDITY)).currentDue as CivilDate

describe('an issuance appeal on a permit whose pack suspends by a hold', () => {
  it('suspends the permit by a hold, cancels its inspections and stops its exercise clock', async () => {
    await bookScheduledSlot(handle.db, permit, world.staff.userId)
    expect(await record('2027-04-01')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
    expect(await inspectionStatuses(handle.db, permit)).toEqual(['cancelled'])
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({ status: 'stopped' })
    expect(await staffStatusLabel(handle.db, world, permit, at('2027-04-02'))).toBe('Suspended')
    expect((await appealCasesOf(handle.db, permit)).map((a) => a.lifecycleKey)).toEqual([
      'xx.board_appeal',
    ])
  })

  it('refuses a second issuance appeal while one is open, as today', async () => {
    await record('2027-04-01')
    expect(await record('2027-04-05')).toEqual({ ok: false, error: errorCopy('not_issued') })
  })

  it('admits a board appeal through the decision route without a second hold', async () => {
    const decision = await recordAdministrativeDecision(
      handle.db,
      world.staff,
      {
        applicationNumber: (await permitRow(handle.db, permit))?.number ?? '',
        occurredOn: '2027-03-20' as CivilDate,
        now: at('2027-03-20'),
      },
      signal,
    )
    if (!decision.ok) throw new Error(decision.error)
    await record('2027-04-01')
    const entries = {
      parentId: decision.value.nodeId,
      kind: 'board_appeal',
      occurredOn: '2027-04-05',
      outcome: '',
      linked: 'no',
    }
    expect(
      await postAction(handle.db, world.staff, addAppealNodeAction, entries, at('2027-04-05')),
    ).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
  })

  it('upholds: releases the hold and extends the clock by the 20 days it was held', async () => {
    const before = await dueOf()
    await record('2027-04-01')
    expect(await resolve('2027-04-21', 'permit_upheld')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await clockOf(handle.db, permit, VALIDITY)).toMatchObject({
      status: 'running',
      currentDue: addDays(before, 20),
    })
    expect(await adjustmentsOf(handle.db, permit, VALIDITY)).toEqual([
      expect.objectContaining({ kind: 'tolling', days: 20, reason: 'Suspended' }),
    ])
  })

  it('revokes: closes the permit as revoked on appeal', async () => {
    await record('2027-04-01')
    expect(await resolve('2027-04-21', 'permit_revoked')).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      stateCategory: 'closed_approved',
      closureReason: 'revoked_on_appeal',
    })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await adjustmentsOf(handle.db, permit, VALIDITY)).toEqual([])
  })

  it('refuses closing the permit while the appeal is open, and allows it once upheld', async () => {
    await record('2027-04-01')
    const close = { permit, transitionKey: 'close', now: at('2027-04-10') }
    expect(await blockedReasons(handle.db, world, close)).toEqual([XX_APPEAL_OPEN_TEXT])
    await resolve('2027-04-21', 'permit_upheld')
    expect(await blockedReasons(handle.db, world, { ...close, now: at('2027-04-22') })).toEqual([])
  })

  it('refuses the uphold move posted to the generic case form', async () => {
    await record('2027-04-01')
    const [appeal] = await appealCasesOf(handle.db, permit)
    expect(
      await postMoveForm(handle.db, world.staff, {
        ref: { kind: 'appeal', id: appeal?.id ?? '' },
        transitionKey: 'uphold_permit',
        rowVersion: appeal?.rowVersion ?? 0,
        values: { acted_on: '2027-04-21' },
        now: at('2027-04-21'),
      }),
    ).toEqual({ ok: false, error: "Record the appeal outcome on the permit's Appeals panel." })
  })
})

describe('the entry points take the closure lock before the permit', () => {
  async function waitsForClosure(running: () => Promise<unknown>) {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const result = running()
    const waited = await blockedOrSettled(handle.db, result)
    const free = await permitRowIsFree(handle.db, permit)
    await closure.commit()
    return { result: await result, waited, free }
  }

  it('waits for an office closure edit before it locks the permit when an appeal is recorded', async () => {
    const { result, waited, free } = await waitsForClosure(() => record('2027-04-01'))
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before it locks the permit when the appeal is resolved', async () => {
    await record('2027-04-01')
    const { result, waited, free } = await waitsForClosure(() =>
      resolve('2027-04-21', 'permit_upheld'),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('takes the appeal before the permit when the appeal is resolved, as a move on the appeal does', async () => {
    await record('2027-04-01')
    const [appeal] = await appealCasesOf(handle.db, permit)
    const moving = await holdOpen(handle.db, (tx) =>
      lockCaseRow(tx, { kind: 'appeal', id: appeal?.id ?? '' }),
    )
    const result = resolve('2027-04-21', 'permit_upheld')
    const waited = await blockedOrSettled(handle.db, result)
    const free = await permitRowIsFree(handle.db, permit)
    await moving.commit()
    expect(await result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
