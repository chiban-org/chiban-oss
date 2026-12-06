import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, auditLog, clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { loadDecisionNotice } from '@/features/applications/decisionNoticeView'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { at } from '@/test/applicationMoveWorld'
import {
  type ByLawWorld,
  certificationCase,
  decidedPermit,
  filedPermit,
  mailNotice,
  panelOffers,
  setupByLawWorld,
} from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

let handle: TestDb
let world: ByLawWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const runDailyJob = (today: string) =>
  runJob(handle.db, clocksDailyJob, { today: d(today) }, signal)

async function rowOf(target: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, target.id))
  return row
}

const movesOf = (target: CaseRef) => caseTransitionsFor(handle.db, target)

async function auditActions(target: CaseRef) {
  const rows = await handle.db.select().from(auditLog).where(eq(auditLog.entityId, target.id))
  return rows.map((r) => r.action)
}

async function certify(
  target: CaseRef,
  entries: { requestedOn: string; outcome: string; decidedOn?: string },
  day = '2027-05-26',
) {
  const { certificationAction } = await import('@/app/(staff)/staff/boards/actions')
  return await postAction(
    handle.db,
    world.staff,
    certificationAction,
    { applicationId: target.id, ...entries },
    at(day),
  )
}

describe('refusal by silence', () => {
  it('refuses by silence the day after the decision deadline and shows the portal label', async () => {
    const silent = await filedPermit(handle.db, world, '2027-03-02')
    await runDailyJob('2027-03-24')
    expect(await rowOf(silent)).toMatchObject({
      state: 'refused_by_law',
      stateCategory: 'closed_denied',
      decidedOn: '2027-03-24',
    })
    const view = await getPortalApplicationView(
      handle.db,
      world.applicant,
      silent.id,
      signal,
      at('2027-03-24'),
    )
    expect(view.ok && view.value.stateLabel).toBe('Refused by operation of law')
  })

  it('does not refuse when the decision notice went out in time', async () => {
    const noticed = await decidedPermit(handle.db, world, '2027-03-02', '2027-03-10')
    await mailNotice(handle.db, world, noticed, '2027-03-22')
    await runDailyJob('2027-03-24')
    expect(await rowOf(noticed)).toMatchObject({ state: 'decided' })
    expect(
      (await handle.db.select().from(clocks).where(eq(clocks.caseId, noticed.id))).find(
        (c) => c.ruleKey === 'xx.bp.decision',
      ),
    ).toMatchObject({ status: 'met', metOn: '2027-03-22' })
  })

  it('shows the decision notice as required, due on the refusal clock, on the refusal-by-silence case', async () => {
    const silent = await filedPermit(handle.db, world, '2027-03-02')
    await runDailyJob('2027-03-24')
    const app = await loadApplicationContext(handle.db, silent.id, signal)
    expect(await loadDecisionNotice(handle.db, app as never)).toMatchObject({
      required: true,
      dueOn: '2027-03-23',
    })
  })
})

describe('deemed approval on request', () => {
  it('deems a case approved at once when the selectmen certify after the deadline, dated their decision', async () => {
    const late = await certificationCase(handle.db, world, '2027-05-19')
    expect(
      await certify(late, {
        requestedOn: '2027-05-20',
        outcome: 'certified',
        decidedOn: '2027-05-25',
      }),
    ).toMatchObject({ ok: true })
    expect((await movesOf(late)).at(-1)).toMatchObject({
      transitionKey: 'deemed_approval',
      effectiveOn: '2027-05-25',
    })
    expect(await rowOf(late)).toMatchObject({
      state: 'decided',
      substep: 'certified_by_selectmen',
      decidedOn: '2027-05-25',
    })
  })

  it('does not deem it approved on a refused request, and records the refusal', async () => {
    const late = await certificationCase(handle.db, world, '2027-05-19')
    expect(await certify(late, { requestedOn: '2027-05-20', outcome: 'refused' })).toMatchObject({
      ok: true,
    })
    await runDailyJob('2027-05-21')
    expect(await rowOf(late)).toMatchObject({ state: 'under_review' })
    expect(await movesOf(late)).toEqual([
      expect.objectContaining({ transitionKey: 'request_certification', toState: null }),
    ])
  })

  it('writes no transition audit for the record-only request', async () => {
    const late = await certificationCase(handle.db, world, '2027-05-19')
    expect(await certify(late, { requestedOn: '2027-05-20', outcome: 'refused' })).toMatchObject({
      ok: true,
    })
    expect((await movesOf(late)).map((m) => m.transitionKey)).toEqual(['request_certification'])
    expect(await auditActions(late)).not.toContain('application.transition')
  })

  it('offers certification on the board panel while a request clock is open', async () => {
    const late = await certificationCase(handle.db, world, '2027-05-19')
    expect(await panelOffers(handle.db, late)).toBe('yes')
    const submitted = await certificationCase(handle.db, world, '2027-05-19', 'submitted')
    expect(await panelOffers(handle.db, submitted)).toBe('no')
  })

  it('refuses a certification before the deadline', async () => {
    const late = await certificationCase(handle.db, world, '2027-05-19')
    expect(await certify(late, { requestedOn: '2027-05-19', outcome: 'certified' })).toMatchObject({
      ok: false,
    })
  })
})
