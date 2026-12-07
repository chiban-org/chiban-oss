import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { errorCopy } from '@/server/actionRunner'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  activeHoldKinds,
  appealCasesOf,
  issuanceSteps,
  issuedPermitOn,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_ISSUANCE_HOLD } from '@/test/packs/xx/issuanceAppealHold'
import { XX_PERMIT_SUSPENSION } from '@/test/packs/xx/suspensionHold'
import { postMoveForm } from '@/test/panelForm'
import { grant, staffWith } from '@/test/staffUsers'

let handle: TestDb
let world: AppLifecycleWorld
let permit: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_ISSUANCE_HOLD)
  permit = await issuedPermitOn(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a move posted to the generic case form', () => {
  it('refuses to withdraw an appeal the recorder may not see, and keeps the permit held', async () => {
    await issuanceSteps(handle.db, world).recordAppealForm(permit, '2027-04-01')
    const [appeal] = await appealCasesOf(handle.db, permit)
    await grant(handle.db, 'reviewer', 'application.manage')
    const manager = await staffWith(handle.db, ['reviewer'])
    expect(
      await postMoveForm(handle.db, manager, {
        ref: { kind: 'appeal', id: appeal?.id ?? '' },
        transitionKey: 'withdraw',
        rowVersion: appeal?.rowVersion ?? 0,
        values: { acted_on: '2027-04-10' },
        now: at('2027-04-10'),
      }),
    ).toEqual({ ok: false, error: errorCopy('forbidden') })
    expect((await appealCasesOf(handle.db, permit))[0]?.state).toBe(appeal?.state)
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_PERMIT_SUSPENSION])
  })
})
