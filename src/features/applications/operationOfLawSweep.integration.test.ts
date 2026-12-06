import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  appealNodes,
  applications,
  auditLog,
  clocks,
  decisionNotices,
  notificationOutbox,
  operationOfLawOutcomes,
} from '@/db/schema'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import {
  appOf,
  clockedApp,
  clockOf,
  DAY_AFTER,
  DUE,
  d,
  handle,
  issue,
  NOW,
  noticeDocument,
  RULE,
  record,
  setupRefusalWorld,
  signal,
  sweep,
  world,
} from '@/test/operationOfLawFixtures'
import { addDays } from '@/types/civilDate'

setupRefusalWorld()

describe('refusal by silence', () => {
  it('refuses an application with no written decision notice the day after its clock runs out', async () => {
    const { applicationId } = await clockedApp()
    expect(await sweep(DUE)).toEqual({ fired: [], noticeOverdue: [] })
    const result = await sweep(DAY_AFTER)
    expect(result.fired).toEqual([applicationId])
    expect((await appOf(applicationId))?.state).toBe('denied')
    const [refusal] = await handle.db
      .select()
      .from(operationOfLawOutcomes)
      .where(eq(operationOfLawOutcomes.applicationId, applicationId))
    expect(refusal).toMatchObject({
      ruleKey: RULE,
      ruleVersion: 1,
      trigger: 'automatic',
      result: 'refused',
      dueOn: DUE,
      firedOn: DAY_AFTER,
    })
    expect((await clockOf(applicationId))?.status).toBe('lapsed')
    const [audit] = await handle.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityId, applicationId),
          eq(auditLog.action, 'application.deemed_refusal'),
        ),
      )
    expect(audit).toMatchObject({ actorKind: 'system', entityType: 'application' })
  })

  it('a notice mailed on the due day meets the clock and nothing fires', async () => {
    const { applicationId } = await clockedApp('decided')
    expect((await record(applicationId, DUE)).ok).toBe(true)
    expect(await sweep(DAY_AFTER)).toEqual({ fired: [], noticeOverdue: [] })
    const clock = await clockOf(applicationId)
    expect(clock).toMatchObject({ status: 'met', metOn: DUE })
    expect((await appOf(applicationId))?.state).toBe('decided')
    const [notice] = await handle.db.select().from(decisionNotices)
    expect(notice).toMatchObject({ applicationId, mailedOn: DUE })
  })

  it('does not refuse an application that has a notice even when its clock was overwritten as overdue', async () => {
    const { applicationId } = await clockedApp()
    await handle.db.insert(decisionNotices).values({
      applicationId,
      documentId: await noticeDocument(applicationId),
      mailedOn: DUE,
      recordedBy: world.staff.userId,
    })
    await handle.db
      .update(clocks)
      .set({ status: 'overdue', metOn: null })
      .where(eq(clocks.applicationId, applicationId))
    expect(await sweep(DAY_AFTER)).toEqual({ fired: [], noticeOverdue: [] })
    expect((await appOf(applicationId))?.state).toBe('under_review')
    const refusals = await handle.db
      .select()
      .from(operationOfLawOutcomes)
      .where(eq(operationOfLawOutcomes.applicationId, applicationId))
    expect(refusals).toEqual([])
  })

  it('issuing without a notice leaves the clock running and lists it as notice overdue, without refusing', async () => {
    const { applicationId } = await clockedApp('under_review')
    await issue(applicationId)
    expect((await clockOf(applicationId))?.status).toBe('running')
    const result = await sweep(DAY_AFTER)
    expect(result).toEqual({ fired: [], noticeOverdue: [applicationId] })
    expect((await appOf(applicationId))?.state).toBe('issued')
    expect((await clockOf(applicationId))?.status).toBe('running')
    expect(await handle.db.select().from(operationOfLawOutcomes)).toEqual([])
  })

  it('leaves a withdrawn application alone', async () => {
    const { applicationId } = await clockedApp('under_review')
    await handle.db
      .update(applications)
      .set({ state: 'withdrawn' })
      .where(eq(applications.id, applicationId))
    expect(await sweep(DAY_AFTER)).toEqual({ fired: [], noticeOverdue: [] })
    expect((await appOf(applicationId))?.state).toBe('withdrawn')
  })

  it('refuses nothing new when the job runs again', async () => {
    const { applicationId } = await clockedApp()
    expect((await sweep(DAY_AFTER)).fired).toEqual([applicationId])
    expect(await sweep(addDays(DAY_AFTER, 1))).toEqual({ fired: [], noticeOverdue: [] })
    expect(await handle.db.select().from(operationOfLawOutcomes)).toHaveLength(1)
  })

  it('queues no overdue email for a refused clock, while a clock still owed its notice gets one', async () => {
    const refused = await clockedApp()
    const owed = await clockedApp('decided')
    const ran = await runJob(handle.db, clocksDailyJob, { today: DAY_AFTER }, signal)
    expect(ran.ok).toBe(true)
    expect((await appOf(refused.applicationId))?.state).toBe('denied')
    const overdue = await handle.db
      .selectDistinct({ applicationId: notificationOutbox.applicationId })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.event, 'clock_overdue'))
    expect(overdue).toEqual([{ applicationId: owed.applicationId }])
  })

  it('opens the administrative appeal path on the refusal date with a system-created node', async () => {
    const { applicationId } = await clockedApp()
    await sweep(DAY_AFTER)
    const [node] = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.applicationId, applicationId))
    expect(node).toMatchObject({
      kind: 'administrative_decision',
      occurredOn: DAY_AFTER,
      outcome: 'denied',
      createdBy: null,
    })
    const [audit] = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, node?.id ?? ''))
    expect(audit).toMatchObject({ actorKind: 'system', action: 'appeal.node.add' })
  })

  it('dates the refusal and its appeal node the day after the clock ran out when the job missed days', async () => {
    const { applicationId } = await clockedApp()
    const late = addDays(DUE, 5)
    expect((await sweep(late)).fired).toEqual([applicationId])
    const [refusal] = await handle.db
      .select()
      .from(operationOfLawOutcomes)
      .where(eq(operationOfLawOutcomes.applicationId, applicationId))
    expect(refusal).toMatchObject({
      trigger: 'automatic',
      result: 'refused',
      dueOn: DUE,
      firedOn: DAY_AFTER,
    })
    const [node] = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.applicationId, applicationId))
    expect(node?.occurredOn).toBe(DAY_AFTER)
    const view = await getStaffApplicationView(handle.db, world.staff, applicationId, NOW, signal)
    expect(view?.decisionNotice?.refusedOn).toBe(DAY_AFTER)
  })

  it('sends no denial notice by itself', async () => {
    const { applicationId } = await clockedApp()
    await sweep(DAY_AFTER)
    expect(await handle.db.select().from(notificationOutbox)).toEqual([])
    expect((await appOf(applicationId))?.state).toBe('denied')
  })

  it('records a notice after a refusal as the refusal notice', async () => {
    const { applicationId } = await clockedApp()
    await sweep(DAY_AFTER)
    expect((await record(applicationId, DAY_AFTER)).ok).toBe(true)
    expect((await appOf(applicationId))?.state).toBe('denied')
  })

  it('refuses a notice while the application has no decision', async () => {
    for (const state of ['submitted', 'under_review'] as const) {
      const { applicationId } = await clockedApp(state)
      expect(await record(applicationId, DUE)).toEqual({ ok: false, error: 'no_decision' })
      expect(await handle.db.select().from(decisionNotices)).toEqual([])
      expect((await clockOf(applicationId))?.status).toBe('running')
    }
  })

  it('refuses a second notice, a future date and a missing document', async () => {
    const { applicationId } = await clockedApp('decided')
    expect((await record(applicationId, DUE)).ok).toBe(true)
    expect(await record(applicationId, DUE)).toEqual({ ok: false, error: 'already_recorded' })
    const other = await clockedApp('decided')
    expect(await record(other.applicationId, '2027-12-01')).toEqual({
      ok: false,
      error: 'future_date',
    })
    const missing = await recordDecisionNotice(
      handle.db,
      world.staff,
      {
        applicationId: other.applicationId,
        documentId: '00000000-0000-0000-0000-000000000000',
        mailedOn: DUE,
      },
      signal,
      NOW,
    )
    expect(missing).toEqual({ ok: false, error: 'document_not_found' })
  })

  it('refuses a notice from an actor without the issue capability', async () => {
    const { applicationId } = await clockedApp()
    const result = await recordDecisionNotice(
      handle.db,
      world.reviewer,
      { applicationId, documentId: await noticeDocument(applicationId), mailedOn: DUE },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: 'forbidden' })
  })
})

describe('refusal edge cases', () => {
  it('refuses an application still in submitted', async () => {
    const { applicationId } = await clockedApp('submitted')
    expect((await sweep(DAY_AFTER)).fired).toEqual([applicationId])
    expect((await appOf(applicationId))?.state).toBe('denied')
  })

  it('collects a failed refusal, restores the clock and leaves the application alone', async () => {
    const { applicationId } = await clockedApp()
    await handle.db
      .update(clocks)
      .set({ status: 'overdue' })
      .where(eq(clocks.applicationId, applicationId))
    const [row] = await handle.db
      .select()
      .from(applications)
      .where(eq(applications.id, applicationId))
    const pins = row?.configPins as Record<string, unknown>
    await handle.db
      .update(applications)
      .set({ configPins: { ...pins, applicationType: '00000000-0000-4000-8000-000000000000' } })
      .where(eq(applications.id, applicationId))
    const result = await handle.db.transaction((tx) => fireAutomaticOutcomes(tx, DAY_AFTER, signal))
    expect(result.fired).toEqual([])
    expect(result.failures).toHaveLength(1)
    expect((await clockOf(applicationId))?.status).toBe('overdue')
    expect((await appOf(applicationId))?.state).toBe('under_review')
    expect(await handle.db.select().from(operationOfLawOutcomes)).toEqual([])
    await handle.db
      .update(applications)
      .set({ configPins: pins })
      .where(eq(applications.id, applicationId))
    expect((await sweep(DAY_AFTER)).fired).toEqual([applicationId])
  })

  it('shows no decision deadline on the portal for an issued permit still owed its notice', async () => {
    const { applicationId } = await clockedApp('under_review')
    await handle.db
      .update(clocks)
      .set({ currentDue: '2020-01-01' })
      .where(eq(clocks.applicationId, applicationId))
    const open = await getPortalApplicationView(handle.db, world.applicant, applicationId, signal)
    expect(open.ok && open.value.decisionDue?.late).toBe(true)
    await handle.db
      .update(applications)
      .set({ state: 'issued', stateCategory: 'active' })
      .where(eq(applications.id, applicationId))
    const view = await getPortalApplicationView(handle.db, world.applicant, applicationId, signal)
    expect(view.ok && view.value.decisionDue).toBeNull()
  })
})
