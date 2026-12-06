import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { nodeWindow } from '@/features/appeals/nodeWindow'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { decideStaffApplication } from '@/features/applications/staffDecision'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppealRoute, ClockRule } from '@/features/packs/schema'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestStore } from '@/test/objectStore'
import {
  appOf,
  clockedApp,
  DAY_AFTER,
  DUE,
  d,
  handle,
  NOW,
  record,
  STARTED,
  setupRefusalWorld,
  signal,
  sweep,
  world,
} from '@/test/operationOfLawFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import { xxPackWith } from '@/test/packs/xx/variants'
import { signedOffReview } from '@/test/reviewFixtures'

setupRefusalWorld()

describe('the decision notice on the staff view and the portal', () => {
  const staffView = async (applicationId: string, now: Date = NOW) =>
    await getStaffApplicationView(handle.db, world.staff, applicationId, now, signal)

  it('reports the due date and citation before a notice is recorded', async () => {
    const { applicationId } = await clockedApp()
    const view = await staffView(applicationId, new Date('2027-03-10T15:00:00Z'))
    expect(view?.decisionNotice).toEqual({
      required: true,
      dueOn: DUE,
      mailedOn: null,
      refusedOn: null,
      finalOn: null,
      citation: 'Vellmora Permit Act 4',
    })
  })

  it('reports the mailed date once a notice is recorded', async () => {
    const { applicationId } = await clockedApp('decided')
    await record(applicationId, '2027-03-15')
    const view = await staffView(applicationId)
    expect(view?.decisionNotice).toMatchObject({ mailedOn: '2027-03-15', refusedOn: null })
  })

  it('reports the refusal date after a refusal and labels the portal record', async () => {
    const { applicationId } = await clockedApp()
    await sweep(DAY_AFTER)
    const view = await staffView(applicationId)
    expect(view?.decisionNotice).toMatchObject({
      dueOn: DUE,
      mailedOn: null,
      refusedOn: DAY_AFTER,
    })
    const portal = await getPortalApplicationView(handle.db, world.applicant, applicationId, signal)
    expect(portal.ok && portal.value.stateLabel).toBe('Refused by operation of law')
  })

  it('leaves an ordinary denial labelled Denied on the portal', async () => {
    const { applicationId } = await clockedApp()
    await handle.db
      .update(applications)
      .set({ state: 'denied', stateCategory: 'closed_denied' })
      .where(eq(applications.id, applicationId))
    const portal = await getPortalApplicationView(handle.db, world.applicant, applicationId, signal)
    expect(portal.ok && portal.value.stateLabel).toBe('Denied')
  })

  it('is null for an application whose rules have no refusal consequence', async () => {
    setActivePackForTest(XX_PACK)
    const { applicationId } = await clockedApp()
    expect((await staffView(applicationId))?.decisionNotice).toBeNull()
  })
})

describe('under the New Hampshire pack', () => {
  beforeEach(() => {
    setActivePackForTest(null)
  })

  it('never fires, and deciding still marks the building decision clock met', async () => {
    const app = await makeApplication(handle.db, world, { state: 'under_review' })
    await handle.db.transaction((tx) =>
      startClocksFor(tx, app.applicationId, 'application_completed', STARTED, signal),
    )
    expect(await sweep(d('2027-06-01'))).toEqual({ fired: [], noticeOverdue: [] })
    await signedOffReview(handle.db, world, app.applicationId, signal)
    const row = await appOf(app.applicationId)
    const decided = await decideStaffApplication(
      handle.db,
      world.staff,
      {
        applicationId: app.applicationId,
        outcome: 'decided',
        expectedRowVersion: row?.rowVersion ?? 0,
        reason: null,
        decidedOn: d('2027-03-10'),
      },
      (await makeTestStore()).store,
      signal,
      NOW,
    )
    expect(decided.ok).toBe(true)
    const rows = await handle.db
      .select()
      .from(clocks)
      .where(eq(clocks.applicationId, app.applicationId))
    expect(rows.find((c) => c.ruleKey === 'nh.bp.decision')?.status).toBe('met')
  })

  it('has no decision notice field on the staff view', async () => {
    const app = await makeApplication(handle.db, world, { state: 'under_review' })
    const view = await getStaffApplicationView(
      handle.db,
      world.staff,
      app.applicationId,
      NOW,
      signal,
    )
    expect(view?.decisionNotice).toBeNull()
  })
})

const CITATION = {
  label: 'Vellmora Permit Act 21',
  url: 'https://laws.example/vellmora/permit-act',
}

function windowRule(key: string, label: string): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: CITATION,
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'administrative_decision',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: { kind: 'appeal_untimely', text: 'The filing is late.' },
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  }
}

describe('the appeal route after a refusal by silence', () => {
  it('chooses the route for a denied administrative decision', async () => {
    const general = windowRule('xx.appeal.admin_general', 'Appeal of an administrative decision')
    const refused = windowRule('xx.appeal.admin_refused', 'Appeal of a refusal')
    const routes: AppealRoute[] = [
      {
        from: 'administrative_decision',
        to: 'board_appeal',
        windowRuleKey: general.key,
        citation: CITATION,
      },
      {
        from: 'administrative_decision',
        when: { outcome: 'denied', label: 'refused' },
        to: 'court_petition',
        windowRuleKey: refused.key,
        citation: CITATION,
      },
    ]
    const rules = [...XX_OPERATION_OF_LAW.manifest.rules, general, refused]
    setActivePackForTest(
      xxPackWith({
        manifest: { ...XX_OPERATION_OF_LAW.manifest, rules },
        pack: { ruleAreas: [{ title: 'All rules', rules }], appealRoutes: routes },
      }),
    )
    const { applicationId } = await clockedApp()
    expect((await sweep(DAY_AFTER)).fired).toEqual([applicationId])
    const [node] = await loadGraphNodeRows(handle.db, applicationId)
    if (node === undefined) throw new Error('missing refusal node')
    expect((await nodeWindow(handle.db, node, signal))?.label).toBe('Appeal of a refusal')
  })
})
