import '@/test/panelForm'
import { issuedNhBuildingPermit } from '@packs/nh/appealWorld.fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { bookScheduledSlot } from '@/test/inspectionSlots'
import {
  activeHoldKinds,
  adjustmentsOf,
  blockedReasons,
  clockOf,
  inspectionStatuses,
  issuanceSteps,
  permitRow,
  staffStatusLabel,
} from '@/test/issuanceAppealWorld'
import { postAction } from '@/test/panelForm'
import { addDays, type CivilDate } from '@/types/civilDate'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const signal = new AbortController().signal
const EXPIRATION = 'town.bp.expiration'
const SUSPENDED = 'Suspended by appeal (RSA 676:6)'

let handle: TestDb
let world: PermitWorld
let lifecycleWorld: AppLifecycleWorld
let permit: string
let steps: ReturnType<typeof issuanceSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(null)
  world = await setupPermitWorld(handle.db)
  lifecycleWorld = world as unknown as AppLifecycleWorld
  permit = await issuedNhBuildingPermit(handle.db, world, '2027-03-02')
  steps = issuanceSteps(handle.db, lifecycleWorld)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const record = (filedOn: string) => steps.recordAppealForm(permit, filedOn)
const resolve = (resolvedOn: string, outcome: 'permit_upheld' | 'permit_revoked') =>
  steps.resolveAppealForm(permit, { resolvedOn, outcome })
const expiration = () => clockOf(handle.db, permit, EXPIRATION)

describe('an appeal of an issued NH building permit', () => {
  it('suspends the permit by the appeal hold and shows the NH status', async () => {
    await bookScheduledSlot(handle.db, permit, world.staff.userId)
    expect(await record('2027-04-01')).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual(['nh.appeal_suspension'])
    expect(await inspectionStatuses(handle.db, permit)).toEqual(['cancelled'])
    expect(await expiration()).toMatchObject({ status: 'stopped' })
    expect(await staffStatusLabel(handle.db, lifecycleWorld, permit, at('2027-04-02'))).toBe(
      SUSPENDED,
    )
  })

  it('upholds with the RSA 676:6 tolling reason', async () => {
    const before = (await expiration()).currentDue as CivilDate
    await record('2027-04-01')
    expect(await resolve('2027-04-21', 'permit_upheld')).toMatchObject({ ok: true })
    expect(await adjustmentsOf(handle.db, permit, EXPIRATION)).toEqual([
      expect.objectContaining({ kind: 'tolling', days: 20, reason: SUSPENDED }),
    ])
    expect(await expiration()).toMatchObject({ currentDue: addDays(before, 20) })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
  })

  it('revokes on appeal: the permit closes as revoked on appeal', async () => {
    await record('2027-04-01')
    expect(await resolve('2027-04-21', 'permit_revoked')).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'closed',
      stateCategory: 'closed_approved',
      closureReason: 'revoked_on_appeal',
    })
  })

  it("refuses closing the permit while the appeal is open, with today's words", async () => {
    await record('2027-04-01')
    const close = { permit, transitionKey: 'close', now: at('2027-04-10') }
    expect(await blockedReasons(handle.db, lifecycleWorld, close)).toEqual([
      'Suspended by appeal (RSA 676:6). Resolve the appeal first.',
    ])
    await resolve('2027-04-21', 'permit_upheld')
    expect(
      await blockedReasons(handle.db, lifecycleWorld, { ...close, now: at('2027-04-22') }),
    ).toEqual([])
  })

  it('refuses a second issuance appeal and admits a board appeal through the decision route', async () => {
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
    if (!decision.ok) throw new AppError(ErrorIds.DB_INVARIANT, decision.error)
    await record('2027-04-01')
    expect(await record('2027-04-05')).toMatchObject({ ok: false })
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
    expect(await activeHoldKinds(handle.db, permit)).toEqual(['nh.appeal_suspension'])
  })
})
