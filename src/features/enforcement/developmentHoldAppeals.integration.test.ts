import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import {
  revokePermitUnderHold,
  suspendPermitUnderHold,
} from '@/features/enforcement/developmentHolds'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody } from '@/test/configFixtures'
import { CURE_NOW } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  HOLD_CLOCK_PACK,
  HOLD_EXERCISE_KEY,
  HOLD_NOW,
  HOLD_TYPE,
  type HoldHelpers,
  type HoldWorld,
  holdHelpers,
  setupHoldWorld,
} from '@/test/holdFixtures'
import { useLateClock } from '@/test/lateClock'
import { withRouteCases } from '@/test/packs/xx/routeCases'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const ISSUED = d('2027-03-05')
const HOLD_APPEAL_PACK: StatePack = withRouteCases(HOLD_CLOCK_PACK, [
  {
    key: 'xx.hold_appeal.1',
    label: 'Vellmora Permit Act 9',
    from: { node: 'administrative_decision' },
    node: 'board_appeal',
    windowRuleKey: null,
    citation: { label: 'Vellmora Permit Act 9', url: 'https://laws.example/vellmora/permit-act' },
  },
])
useLateClock()

let handle: TestDb
let world: HoldWorld
let hold: HoldHelpers

beforeEach(async () => {
  handle = await makeTestDb()
  const permit = await setupPermitWorld(handle.db)
  setActivePackForTest(HOLD_APPEAL_PACK)
  world = await setupHoldWorld(handle.db, permit, [
    'xx.bp.decision',
    HOLD_EXERCISE_KEY,
    'xx.appeal.suspension',
  ])
  hold = holdHelpers(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function clockedPermit(): Promise<string> {
  const permitId = await hold.issuedPermit()
  await handle.db.transaction((tx) => startClocksFor(tx, permitId, 'permit_issued', ISSUED, signal))
  return permitId
}

async function permitState(applicationId: string) {
  const [app] = await handle.db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const rows = await handle.db.select().from(clocks).where(clocksOfApplication(applicationId))
  const clock = rows.find((c) => c.ruleKey === HOLD_EXERCISE_KEY)
  return { state: app?.state, clock: clock?.status, due: clock?.currentDue }
}

function suspend(holdId: string, applicationId: string, actedOn: CivilDate) {
  return suspendPermitUnderHold(
    handle.db,
    world.permit.staff,
    { holdId, applicationId, actedOn },
    signal,
  )
}

function revoke(holdId: string, applicationId: string, actedOn: CivilDate) {
  return revokePermitUnderHold(
    handle.db,
    world.permit.staff,
    { holdId, applicationId, actedOn },
    signal,
  )
}

const DONE = { ok: true, value: undefined }

describe('closing a permit suspended by a hold', () => {
  it('refuses a revocation dated before the suspension it replaces', async () => {
    const permitId = await clockedPermit()
    const { holdId } = await hold.heldCase()
    expect(await suspend(holdId, permitId, d('2027-03-14'))).toEqual(DONE)
    expect(await revoke(holdId, permitId, d('2027-03-13'))).toEqual({
      ok: false,
      error: 'before_suspension',
    })
    expect(await revoke(holdId, permitId, d('2027-03-14'))).toEqual(DONE)
    expect((await permitState(permitId)).state).toBe('closed')
  })
})

describe('submitting a draft while a hold is placed', () => {
  it('refuses inside the transaction when the hold lands after the first check', async () => {
    const draft = await makeApplication(handle.db, world.permit, {}, CURE_NOW, HOLD_TYPE)
    const noticed = await hold.noticedCase()
    const racing = new Proxy(handle.db, {
      get(target, key, receiver) {
        if (key !== 'transaction') return Reflect.get(target, key, receiver) as unknown
        return async (...args: Parameters<Db['transaction']>) => {
          const placed = await hold.place(noticed.caseId)
          if (!placed.ok) throw new Error(placed.error)
          return await target.transaction(...args)
        }
      },
    })
    const submitted = await submitApplication(
      racing,
      world.permit.applicant,
      {
        applicationId: draft.applicationId,
        values: { classification: 'residential' },
        attestation: { statementSha256: attestationHash(appTypeBody().attestationText) },
      },
      signal,
      HOLD_NOW,
    )
    expect(submitted).toEqual({ ok: false, error: 'parcel_held' })
    const [row] = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, draft.applicationId))
    expect(row?.state).toBe('draft')
  })
})
