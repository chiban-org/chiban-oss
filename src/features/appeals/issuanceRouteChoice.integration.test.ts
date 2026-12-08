import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { issuanceAppealOffer, recordAppeal } from '@/features/appeals/appeals'
import { loadApplicationContext } from '@/features/applications/context'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppealRoute, Lifecycle, StatePack } from '@/features/packs/schema'
import { NOTICE_RECEIVED_FIELD } from '@/features/packs/schema/appealRoutes'
import {
  type AppealCaseWorld,
  appealsOf,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_APPEAL_CASES,
  XX_APPEAL_ROUTES,
  XX_REHEARING_WINDOW,
} from '@/test/packs/xx/appealLifecycles'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const ISSUANCE = XX_APPEAL_ROUTES.find((r) => r.key === 'xx.issuance_appeal') as AppealRoute

let handle: TestDb
let w: AppealCaseWorld

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const NOTICE_FIELD = {
  key: NOTICE_RECEIVED_FIELD,
  label: 'Date notice received',
  type: 'date' as const,
  required: false,
}

function askingReceipt(l: Lifecycle): Lifecycle {
  if (l.key !== ISSUANCE.lifecycle) return l
  return {
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === ISSUANCE.openWith
        ? { ...t, action: { ...t.action, extraFields: [NOTICE_FIELD] } }
        : t,
    ),
  }
}

function withIssuanceRoutes(routes: AppealRoute[], ask = false): StatePack {
  const manifest = XX_APPEAL_CASES.manifest
  return {
    ...XX_APPEAL_CASES,
    manifest: ask
      ? { ...manifest, lifecycles: (manifest.lifecycles ?? []).map(askingReceipt) }
      : manifest,
    appealRoutes: [
      ...XX_APPEAL_CASES.appealRoutes.filter((r) => r.key !== ISSUANCE.key),
      ...routes,
    ],
  }
}

async function issuedPermit(): Promise<{ permit: string; classification: string }> {
  const mover = applicationMover(handle.db, w.world, '2027-04-10')
  const permit = await mover.made('decided')
  unwrap(await mover.move(permit, w.world.staff, { purpose: 'issue' }, '2027-04-12'))
  const app = await loadApplicationContext(handle.db, permit, signal)
  return { permit, classification: app?.typeBody.classification ?? '' }
}

async function offerFor(permit: string) {
  const app = await loadApplicationContext(handle.db, permit, signal)
  if (app === null) return null
  return await issuanceAppealOffer(handle.db, app, signal)
}

const record = (permit: string, filedOn: string, extra: Record<string, unknown> = {}) =>
  recordAppeal(
    handle.db,
    w.world.staff,
    {
      applicationId: permit,
      filedOn: filedOn as CivilDate,
      appellantName: 'Abutting owner',
      ...extra,
    },
    signal,
    { now: at(filedOn) },
  )

describe('the issuance appeal the staff page offers', () => {
  it('does not offer the form where no issuance route serves the classification', async () => {
    const { permit, classification } = await issuedPermit()
    setActivePackForTest(
      withIssuanceRoutes([{ ...ISSUANCE, excludedClassifications: [classification] }]),
    )
    expect(await offerFor(permit)).toEqual({ accepts: false, routes: [] })
    expect(await record(permit, '2027-04-20')).toEqual({ ok: false, error: 'not_issued' })
  })

  it('offers each route that serves, and asks which when there are two', async () => {
    const { permit } = await issuedPermit()
    const second = { ...ISSUANCE, key: 'xx.code_appeal', label: 'Building code appeal' }
    setActivePackForTest(withIssuanceRoutes([ISSUANCE, second]))
    expect(await offerFor(permit)).toEqual({
      accepts: true,
      routes: [
        { key: ISSUANCE.key, label: ISSUANCE.label, asksNoticeReceipt: false },
        { key: 'xx.code_appeal', label: 'Building code appeal', asksNoticeReceipt: false },
      ],
    })
    expect(await record(permit, '2027-04-20')).toEqual({ ok: false, error: 'route_required' })
    expect(await record(permit, '2027-04-20', { routeKey: 'xx.code_appeal' })).toMatchObject({
      ok: true,
    })
    expect(await appealsOf(handle.db, permit)).toEqual([
      expect.objectContaining({ routeKey: 'xx.code_appeal' }),
    ])
  })
})

describe('the filing window on an issuance route', () => {
  const windowed = { ...ISSUANCE, windowRuleKey: XX_REHEARING_WINDOW }

  it('refuses an appeal filed after the window counted from the issuing move', async () => {
    const { permit } = await issuedPermit()
    setActivePackForTest(withIssuanceRoutes([windowed]))
    expect(await record(permit, '2027-05-13')).toEqual({ ok: false, error: 'filed_late' })
    expect(await appealsOf(handle.db, permit)).toEqual([])
    expect(await record(permit, '2027-05-12')).toMatchObject({ ok: true })
  })

  it('counts from the date the appellant received notice when the route says so', async () => {
    const { permit } = await issuedPermit()
    const fromReceipt: AppealRoute = { ...windowed, windowStartsFrom: 'appellant_notice_receipt' }
    setActivePackForTest(withIssuanceRoutes([fromReceipt], true))
    expect((await offerFor(permit))?.routes).toEqual([
      { key: ISSUANCE.key, label: ISSUANCE.label, asksNoticeReceipt: true },
    ])
    expect(await record(permit, '2027-05-20')).toEqual({ ok: false, error: 'filed_late' })
    expect(await record(permit, '2027-05-20', { noticeReceivedOn: '2027-05-21' })).toEqual({
      ok: false,
      error: 'notice_after_filing',
    })
    expect(await record(permit, '2027-05-20', { noticeReceivedOn: '2027-04-25' })).toMatchObject({
      ok: true,
    })
    const [appeal] = await appealsOf(handle.db, permit)
    const [opening] = await handle.db
      .select({ payload: caseTransitions.payload })
      .from(caseTransitions)
      .where(
        and(
          eq(caseTransitions.caseId, appeal?.id ?? ''),
          eq(caseTransitions.transitionKey, 'file'),
        ),
      )
    expect(opening?.payload).toMatchObject({ notice_received_on: '2027-04-25' })
  })
})
