import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError } from '@/constants/errorIds'
import { appealNodes, auditLog, clockAdjustments, clocks, recordEvents } from '@/db/schema'
import {
  liveFiredOutcome,
  recordFiredOutcome,
  shownOutcomeOf,
} from '@/features/applications/firedOutcomes'
import { transitionApplication } from '@/features/applications/transition'
import type { LegislativeActionInput } from '@/features/mapAmendments/overrideCheck'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { setActivePackForTest } from '@/features/packs/registry'
import { portalStateLabel } from '@/features/portal/portalStateLabel'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationRow,
  at,
  clockRows,
  clockStatus,
  completedMapAmendment,
  heldCommissionHearing,
  nodesOf,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

function action(overrides: Partial<LegislativeActionInput>): LegislativeActionInput {
  return {
    applicationId: app,
    votedOn: d('2027-05-29'),
    result: 'denied',
    path: 'commission_record',
    conditions: [],
    findings: 'Traffic.',
    planFinding: null,
    votesYes: 4,
    votesNo: 3,
    bodySize: 7,
    ...overrides,
  }
}

async function firedCase(result: 'approve' | 'disapprove'): Promise<void> {
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId, { result })
  expect(await runDaily(handle.db, '2027-06-09')).toMatchObject({ fired: [app], failures: [] })
  const sent = await recordTransmittal(
    handle.db,
    world.staff,
    { applicationId: app, transmittedOn: d('2027-03-20') },
    signal,
    at('2027-06-13'),
  )
  expect(sent.ok).toBe(true)
}

function act(input: LegislativeActionInput) {
  return recordLegislativeAction(handle.db, world.staff, input, signal, at('2027-06-13'))
}

async function liveClocks(ruleKey: string) {
  return (await clockRows(handle.db, app, ruleKey))
    .filter((c) => c.status !== 'superseded')
    .map(({ startDate, currentDue }) => ({ startDate, currentDue }))
}

async function auditActions(): Promise<string[]> {
  const rows = await handle.db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, app))
  return rows.map((r) => r.action)
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a council vote entered after the outcome fired', () => {
  it('supersedes a fired approval with a council denial dated day 80 and entered day 95', async () => {
    await firedCase('approve')
    const r = await act(action({ votedOn: d('2027-05-29') }))
    expect(r.ok).toBe(true)
    expect(await applicationRow(handle.db, app)).toMatchObject({
      state: 'denied',
      decidedOn: '2027-05-29',
    })
    expect(await liveFiredOutcome(handle.db, app)).toBeNull()
    expect(await shownOutcomeOf(handle.db, app)).toBeNull()
    expect(await nodesOf(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-05-29', outcome: 'denied' },
    ])
    expect(await liveClocks('xx.appeal.map_court')).toEqual([
      { startDate: '2027-05-29', currentDue: '2027-06-28' },
    ])
    expect(await clockStatus(handle.db, app, 'xx.ma.legislative')).toEqual({
      status: 'met',
      metOn: '2027-05-29',
    })
    expect(await portalStateLabel(handle.db, app, 'denied')).toBe('Denied')
    expect(await auditActions()).toContain('application.outcome_superseded')
  })

  it('offers a council vote taken on or before the last day after the outcome fired', async () => {
    await firedCase('approve')
    const panel = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-06-13'))
    expect(panel?.council).toMatchObject({ offersAction: false, lateVoteBy: '2027-06-08' })
    expect((await act(action({ votedOn: d('2027-05-29') }))).ok).toBe(true)
    const after = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-06-13'))
    expect(after?.council.lateVoteBy).toBeNull()
  })

  it('refuses to revive a fired approval that was withdrawn afterwards', async () => {
    await firedCase('approve')
    const row = await applicationRow(handle.db, app)
    const withdrawn = await handle.db.transaction((tx) =>
      transitionApplication(
        tx,
        world.staff,
        {
          applicationId: app,
          to: 'withdrawn',
          expectedRowVersion: row.rowVersion,
          onDate: d('2027-06-12'),
        },
        signal,
      ),
    )
    if (!withdrawn.ok) throw new Error(JSON.stringify(withdrawn.error))
    const refused = await act(action({ votedOn: d('2027-05-29') }))
    expect(refused.ok ? null : refused.error).toBe('application_closed')
    expect(await applicationRow(handle.db, app)).toMatchObject({ state: 'withdrawn' })
    expect(await liveFiredOutcome(handle.db, app)).not.toBeNull()
  })

  it('refuses a council vote dated day 91 after firing', async () => {
    await firedCase('approve')
    const refused = await act(action({ votedOn: d('2027-06-09') }))
    expect(refused.ok ? null : refused.error).toBe('after_deadline')
  })

  it('supersedes a fired disapproval with an adopting override and leaves no clock stopped', async () => {
    await firedCase('disapprove')
    expect(await applicationRow(handle.db, app)).toMatchObject({ state: 'denied' })
    const r = await act(
      action({
        result: 'adopted',
        planFinding: 'agrees_with_plan',
        findings: 'The plan calls for it.',
      }),
    )
    expect(r.ok).toBe(true)
    expect(await applicationRow(handle.db, app)).toMatchObject({
      state: 'decided',
      substep: 'adopted',
      decidedOn: '2027-05-29',
    })
    const denials = await handle.db
      .select()
      .from(recordEvents)
      .where(and(eq(recordEvents.applicationId, app), eq(recordEvents.kind, 'application_denied')))
    expect(denials).toEqual([])
    const stopped = await handle.db
      .select({ id: clocks.id })
      .from(clocks)
      .where(and(eq(clocks.applicationId, app), eq(clocks.status, 'stopped')))
    const waived = await handle.db
      .select({ clockId: clockAdjustments.clockId })
      .from(clockAdjustments)
    expect(stopped.filter((c) => !waived.some((w) => w.clockId === c.id))).toEqual([])
    expect(await nodesOf(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-05-29', outcome: 'approved' },
    ])
  })

  it('refuses supersession when a court petition was filed against the fired outcome', async () => {
    await firedCase('approve')
    const [fired] = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.applicationId, app))
    await handle.db.insert(appealNodes).values({
      kind: 'court_petition',
      applicationId: app,
      parentId: fired?.id ?? '',
      occurredOn: '2027-06-10',
      createdBy: world.staff.userId,
    })
    const refused = await act(action({ votedOn: d('2027-05-29') }))
    expect(refused.ok ? null : refused.error).toBe('appeal_filed')
    expect(await liveFiredOutcome(handle.db, app)).not.toBeNull()
  })

  it('never writes a second fired row', async () => {
    await firedCase('approve')
    await expect(
      handle.db.transaction((tx) =>
        recordFiredOutcome(tx, {
          applicationId: app,
          ruleKey: 'xx.ma.legislative',
          ruleVersion: 1,
          trigger: 'automatic',
          result: 'recommendation_final',
          dueOn: d('2027-06-08'),
          firedOn: d('2027-06-09'),
        }),
      ),
    ).rejects.toBeInstanceOf(AppError)
  })
})
