import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { KY_BOA_SUITE } from '@/test/kyBoardOfAdjustmentFixtures'
import { suiteWorld } from '@/test/packSuite/world'
import {
  appealsOn,
  DAILY_JOB,
  kyAppealSteps,
  lastMove,
  linksTo,
  permitRow,
} from './appealCase.fixtures'

let handle: TestDb
let steps: ReturnType<typeof kyAppealSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  steps = kyAppealSteps(handle.db, await suiteWorld(handle.db, KY_BOA_SUITE))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an appeal of an issued Kentucky permit', () => {
  it('leaves the permit issued while the appeal is open', async () => {
    const permit = await steps.issuedPermit()
    expect(await steps.recordAppealForm(permit, '2027-03-25')).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({ state: 'issued' })
  })

  it('revokes the permit when the appeal succeeds', async () => {
    const permit = await steps.issuedPermit()
    await steps.recordAppealForm(permit, '2027-03-25')
    const resolved = await steps.resolveAppealForm(permit, {
      resolvedOn: '2027-05-01',
      outcome: 'permit_revoked',
    })
    expect(resolved).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'closed',
      stateCategory: 'closed_approved',
      closureReason: 'revoked_on_appeal',
    })
    expect(await lastMove(handle.db, permit)).toMatchObject({
      transitionKey: 'revoke',
      effectiveOn: '2027-05-01',
    })
  })

  it('keeps the permit issued when the appeal fails', async () => {
    const permit = await steps.issuedPermit()
    await steps.recordAppealForm(permit, '2027-03-25')
    const resolved = await steps.resolveAppealForm(permit, {
      resolvedOn: '2027-05-01',
      outcome: 'permit_upheld',
    })
    expect(resolved).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({ state: 'issued' })
    expect(await lastMove(handle.db, permit)).toMatchObject({ transitionKey: 'issue' })
  })

  it('records the appeal as a Kentucky board appeal case on the issuing move', async () => {
    const permit = await steps.issuedPermit()
    await steps.recordAppealForm(permit, '2027-03-25')
    expect(await appealsOn(handle.db, permit)).toEqual([
      expect.objectContaining({
        lifecycleKey: 'ky.board_appeal',
        routeKey: 'ky.issuance_appeal',
        state: 'filed',
      }),
    ])
    const issued = await lastMove(handle.db, permit)
    expect(await linksTo(handle.db, permit)).toEqual([
      expect.objectContaining({ linkKind: 'ky.appeal_of', targetTransitionId: issued?.id }),
    ])
  })

  it('records a successful appeal on a permit that has expired without revoking it', async () => {
    const permit = await steps.issuedPermit()
    await steps.recordAppealForm(permit, '2027-03-25')
    await steps.moveBy(permit, { purpose: 'expire', on: '2027-04-10' }, DAILY_JOB)
    const resolved = await steps.resolveAppealForm(permit, {
      resolvedOn: '2027-05-01',
      outcome: 'permit_revoked',
    })
    expect(resolved).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({
      state: 'expired',
      closureReason: null,
    })
    expect(await lastMove(handle.db, permit)).toMatchObject({ transitionKey: 'expire' })
    expect(await appealsOn(handle.db, permit)).toEqual([
      expect.objectContaining({ state: 'revoked' }),
    ])
  })
})
