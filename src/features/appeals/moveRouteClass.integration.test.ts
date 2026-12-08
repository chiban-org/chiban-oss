import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { issuanceAppealOffer, recordAppeal } from '@/features/appeals/appeals'
import { loadApplicationContext } from '@/features/applications/context'
import type { DecisionClass } from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppealRoute, Lifecycle, StatePack } from '@/features/packs/schema'
import { type AppealCaseWorld, setupAppealCaseWorld, unwrap } from '@/test/appealCaseSteps'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_APPEAL_CASES, XX_APPEAL_ROUTES } from '@/test/packs/xx/appealLifecycles'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const ISSUANCE = XX_APPEAL_ROUTES.find((r) => r.key === 'xx.issuance_appeal') as AppealRoute

let handle: TestDb
let w: AppealCaseWorld
let offered: Awaited<ReturnType<typeof issuanceAppealOffer>> | null = null

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function issuedAdministratively(l: Lifecycle): Lifecycle {
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.purpose === 'issue' ? { ...t, decisionClass: 'administrative' as const } : t,
    ),
  }
}

function issuanceRouteFor(decisionClass: DecisionClass): StatePack {
  const manifest = XX_APPEAL_CASES.manifest
  return {
    ...XX_APPEAL_CASES,
    manifest: { ...manifest, lifecycles: (manifest.lifecycles ?? []).map(issuedAdministratively) },
    appealRoutes: [
      ...XX_APPEAL_CASES.appealRoutes.filter((r) => r.key !== ISSUANCE.key),
      { ...ISSUANCE, when: { decisionClass: [decisionClass], label: 'the issuing decision' } },
    ],
  }
}

async function appealOfIssuedPermit(pack: StatePack) {
  setActivePackForTest(pack)
  const mover = applicationMover(handle.db, w.world, '2027-04-10')
  const permit = await mover.made('decided')
  unwrap(await mover.move(permit, w.world.staff, { purpose: 'issue' }, '2027-04-12'))
  const app = await loadApplicationContext(handle.db, permit, signal)
  offered = app === null ? null : await issuanceAppealOffer(handle.db, app, signal)
  return await recordAppeal(
    handle.db,
    w.world.staff,
    {
      applicationId: permit,
      filedOn: '2027-04-20' as CivilDate,
      appellantName: 'Abutting owner',
    },
    signal,
    { now: at('2027-04-20') },
  )
}

describe('a route from a move that lists decision classes', () => {
  it('opens when the challenged move is of a listed class', async () => {
    expect(await appealOfIssuedPermit(issuanceRouteFor('administrative'))).toMatchObject({
      ok: true,
    })
    expect(offered).toMatchObject({ accepts: true, routes: [{ key: ISSUANCE.key }] })
  })

  it('refuses when the challenged move is of another class', async () => {
    expect(await appealOfIssuedPermit(issuanceRouteFor('legislative'))).toEqual({
      ok: false,
      error: 'not_issued',
    })
    expect(offered).toEqual({ accepts: false, routes: [] })
  })
})
