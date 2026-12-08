import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { refuseField } from '@/server/formInput'
import { makeTestDb, type TestDb } from '@/test/db'
import { KY_BOA_SUITE } from '@/test/kyBoardOfAdjustmentFixtures'
import { suiteWorld } from '@/test/packSuite/world'
import { appealsOn, kyAppealSteps, permitRow } from './appealCase.fixtures'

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

describe('a building code appeal of an issued Kentucky permit', () => {
  it('opens on the local appeals board route and revokes the permit when it succeeds', async () => {
    const permit = await steps.issuedPermit()
    const filed = await steps.recordAppealForm(permit, '2027-05-20', {
      routeKey: 'ky.building_appeal',
    })
    expect(filed).toMatchObject({ ok: true })
    expect(await appealsOn(handle.db, permit)).toEqual([
      expect.objectContaining({
        lifecycleKey: 'ky.building_appeal',
        routeKey: 'ky.building_appeal',
      }),
    ])
    const resolved = await steps.resolveAppealForm(permit, {
      resolvedOn: '2027-06-01',
      outcome: 'permit_revoked',
    })
    expect(resolved).toMatchObject({ ok: true })
    expect(await permitRow(handle.db, permit)).toMatchObject({ closureReason: 'revoked_on_appeal' })
  })

  it('asks which appeal when none is named', async () => {
    const permit = await steps.issuedPermit()
    expect(await steps.recordAppealForm(permit, '2027-03-20', { routeKey: '' })).toEqual(
      refuseField('routeKey', 'Choose which appeal this is.'),
    )
  })
})

describe('a zoning and a building code appeal open on one Kentucky permit', () => {
  it('resolves them from the permit form in the order they were filed', async () => {
    const permit = await steps.issuedPermit()
    await steps.recordAppealForm(permit, '2027-03-20')
    await steps.recordAppealForm(permit, '2027-03-25', { routeKey: 'ky.building_appeal' })
    const upheld = { resolvedOn: '2027-04-10', outcome: 'permit_upheld' as const }
    expect(await steps.resolveAppealForm(permit, upheld)).toMatchObject({ ok: true })
    const states = async () =>
      (await appealsOn(handle.db, permit)).map((a) => [a.routeKey, a.state]).sort()
    expect(await states()).toEqual([
      ['ky.building_appeal', 'filed'],
      ['ky.issuance_appeal', 'upheld'],
    ])
    const revoked = { resolvedOn: '2027-04-20', outcome: 'permit_revoked' as const }
    expect(await steps.resolveAppealForm(permit, revoked)).toMatchObject({ ok: true })
    expect(await states()).toEqual([
      ['ky.building_appeal', 'revoked'],
      ['ky.issuance_appeal', 'upheld'],
    ])
    expect(await permitRow(handle.db, permit)).toMatchObject({ closureReason: 'revoked_on_appeal' })
  })
})

describe('the filing window of a zoning appeal of an issued Kentucky permit', () => {
  it('refuses an appeal filed more than 30 days after the permit issued', async () => {
    const permit = await steps.issuedPermit()
    expect(await steps.recordAppealForm(permit, '2027-04-01')).toEqual(
      refuseField('filedOn', 'The appeal was filed after its filing window closed.'),
    )
    expect(await appealsOn(handle.db, permit)).toEqual([])
  })

  it('counts the 30 days from the date the appellant received notice (KRS 100.261)', async () => {
    const permit = await steps.issuedPermit()
    const filed = await steps.recordAppealForm(permit, '2027-04-20', {
      noticeReceivedOn: '2027-03-25',
    })
    expect(filed).toMatchObject({ ok: true })
  })
})
