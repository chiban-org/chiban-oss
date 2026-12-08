import { ME_PACK } from '@packs/me'
import { ME_CLASSIFICATIONS } from '@packs/me/classifications'
import { ME_DIRECT_ISSUE_SWITCH } from '@packs/me/lifecycles/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, inspections } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { Actor } from '@/features/auth/actor'
import { startClocksFor } from '@/features/clocks/startClocks'
import { getPublished } from '@/features/config/store'
import { overrideAdministrativeGate } from '@/features/gates/overrides'
import { recordInspectionResult } from '@/features/inspections/recordResult'
import { requestInspection } from '@/features/inspections/requestInspection'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  checklistIdFor,
  INSPECTION_NOW,
  type InspectionWorld,
  passingItems,
  RESULT_NOW,
  scheduledInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { postAction, postMoveForm } from '@/test/panelForm'
import { grant, staffWith } from '@/test/staffUsers'
import { clockRows } from '@/test/triggerClockFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const ISSUED = '2027-06-20' as CivilDate
const RESULT_DAY = '2027-07-07'
const PLUMBING_TYPE = 'MPL'
const SHORELAND_TYPE = 'MSZ'

let handle: TestDb
let w: InspectionWorld
let plumber: Actor

async function publishType(typeKey: string, prefix: string, classification: string) {
  const electrical = await getPublished(handle.db, 'application_type', 'EL', signal)
  const body = electrical?.body as ApplicationTypeBody
  await saveAndPublish(handle.db, w.world.admin, 'application_type', typeKey, {
    ...body,
    key: typeKey,
    label: classification,
    prefix,
    classification,
    bindings: ME_CLASSIFICATIONS.find((c) => c.key === classification)?.mandatoryRuleKeys ?? [],
    workflow: { ...body.workflow, switches: { [ME_DIRECT_ISSUE_SWITCH]: true } },
  })
}

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  setActivePackForTest(ME_PACK)
  await publishType(PLUMBING_TYPE, 'PL', 'me.internal_plumbing')
  await publishType(SHORELAND_TYPE, 'SZ', 'me.shoreland_permit')
  plumber = await staffWith(handle.db, ['plumbing_inspector'])
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function permit(typeKey = PLUMBING_TYPE): Promise<string> {
  const made = await makeApplication(
    handle.db,
    w.world,
    { state: 'issued', issuedOn: ISSUED },
    INSPECTION_NOW,
    typeKey,
  )
  await handle.db.transaction((tx) =>
    startClocksFor(tx, made.applicationId, 'permit_issued', ISSUED, signal),
  )
  return made.applicationId
}

const inspectionRef = (id: string): CaseRef => ({ kind: 'inspection', id })

async function rowVersionOf(id: string): Promise<number> {
  const [row] = await handle.db.select().from(inspections).where(eq(inspections.id, id))
  return row?.rowVersion ?? 0
}

async function resultForm(id: string, result: 'passed' | 'failed') {
  const [row] = await handle.db.select().from(inspections).where(eq(inspections.id, id))
  const items = await passingItems(handle.db, row?.applicationId ?? '', 'rough')
  const form: Record<string, string> = {
    inspectionId: id,
    expectedRowVersion: String(row?.rowVersion ?? 0),
    result,
  }
  items.forEach((item, i) => {
    form[`item:${item.itemKey}`] = result === 'failed' && i === 0 ? 'fail' : 'pass'
  })
  if (result === 'failed') form.notes = 'Vent stack short of the drawings.'
  return form
}

async function recordResult(id: string, result: 'passed' | 'failed') {
  const { recordResultAction } = await import(
    '@/app/(staff)/staff/inspections/[inspectionId]/actions'
  )
  return await postAction(
    handle.db,
    plumber,
    recordResultAction,
    await resultForm(id, result),
    RESULT_NOW,
  )
}

async function eventKeysOf(applicationId: string): Promise<string[]> {
  return (await caseEventsFor(handle.db, { kind: 'application', id: applicationId }))
    .map((e) => e.key)
    .filter((k) => k.startsWith('inspection_'))
}

async function closePermit(applicationId: string, actor: Actor) {
  await overrideAdministrativeGate(
    handle.db,
    w.world.staff,
    {
      applicationId,
      gateKey: 'closure.requirement_met',
      reason: 'Work abandoned before the final inspection.',
    },
    signal,
  )
  const [app] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const closed = await handle.db.transaction((tx) =>
    moveApplication(
      tx,
      actor,
      {
        applicationId,
        purpose: 'close',
        expectedRowVersion: app?.rowVersion ?? 0,
        effectiveOn: '2027-07-02' as CivilDate,
      },
      signal,
      new Date('2027-07-02T15:00:00Z'),
    ),
  )
  if (!closed.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(closed.error))
}

async function lastMoveOf(id: string) {
  return (await caseTransitionsFor(handle.db, inspectionRef(id))).at(-1)
}

describe('inspection moves', () => {
  it('meets the permit validity clock through the event a failed result emits on the permit, through the result form', async () => {
    const applicationId = await permit()
    const id = await scheduledInspection(handle.db, plumber, applicationId, 'rough')
    expect(await recordResult(id, 'failed')).toMatchObject({ ok: true })
    expect(
      (await clockRows(handle.db, applicationId)).find((c) => c.ruleKey === 'me.plumbing.validity'),
    ).toMatchObject({ status: 'met', metOn: RESULT_DAY })
    expect(await eventKeysOf(applicationId)).toEqual(['inspection_recorded'])
    expect(await lastMoveOf(id)).toMatchObject({ transitionKey: 'record_fail', outcome: 'failed' })
  })

  it('emits both events on a pass, recorded before passed', async () => {
    const applicationId = await permit()
    const id = await scheduledInspection(handle.db, plumber, applicationId, 'rough')
    expect(await recordResult(id, 'passed')).toMatchObject({ ok: true })
    expect(await eventKeysOf(applicationId)).toEqual(['inspection_recorded', 'inspection_passed'])
    expect(await lastMoveOf(id)).toMatchObject({ transitionKey: 'record_pass', outcome: 'passed' })
  })

  it('cancels open inspections when the permit is closed', async () => {
    const applicationId = await permit(SHORELAND_TYPE)
    const id = await scheduledInspection(handle.db, w.inspector, applicationId, 'rough')
    await closePermit(applicationId, w.world.staff)
    expect(await loadCaseRow(handle.db, inspectionRef(id))).toMatchObject({ state: 'cancelled' })
    expect(await lastMoveOf(id)).toMatchObject({
      transitionKey: 'cancel_for_permit',
      outcome: 'permit_closed',
      effectiveOn: '2027-07-02',
    })
  })

  it('cancels open inspections when a permit issuer holding no inspection capability closes the permit', async () => {
    const applicationId = await permit(SHORELAND_TYPE)
    const id = await scheduledInspection(handle.db, w.inspector, applicationId, 'rough')
    await grant(handle.db, 'admin', 'permit.issue')
    await closePermit(applicationId, w.world.admin)
    expect(await lastMoveOf(id)).toMatchObject({
      transitionKey: 'cancel_for_permit',
      recordedBy: null,
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
    })
  })

  it('allows a reinspection only of a failed inspection', async () => {
    const applicationId = await permit()
    const id = await scheduledInspection(handle.db, plumber, applicationId, 'rough')
    await recordResult(id, 'failed')
    const again = await requestInspection(
      handle.db,
      plumber,
      {
        applicationId,
        checklistVersionId: await checklistIdFor(handle.db, applicationId, 'rough'),
        channel: 'phone',
        contactName: 'Pat Contact',
        reinspectionOf: id,
      },
      signal,
      { now: RESULT_NOW },
    )
    expect(again.ok).toBe(true)
  })

  it('locks the permit before the inspection', async () => {
    const applicationId = await permit()
    const id = await scheduledInspection(handle.db, plumber, applicationId, 'rough')
    const outcome = await runWhileCaseLocked(
      handle.db,
      { kind: 'application', id: applicationId },
      async () =>
        await recordInspectionResult(
          handle.db,
          plumber,
          {
            inspectionId: id,
            expectedRowVersion: await rowVersionOf(id),
            result: 'passed',
            items: await passingItems(handle.db, applicationId, 'rough'),
          },
          signal,
          { now: RESULT_NOW },
        ),
      (tx) => skipLockedRows(tx, inspectionRef(id)),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
  })

  it('refuses each inspection move on the generic action', async () => {
    const applicationId = await permit()
    const id = await scheduledInspection(handle.db, plumber, applicationId, 'rough')
    for (const transitionKey of ['book', 'cancel', 'record_pass', 'record_fail']) {
      expect(
        await postMoveForm(handle.db, w.official, {
          ref: inspectionRef(id),
          transitionKey,
          rowVersion: await rowVersionOf(id),
          values: { acted_on: RESULT_DAY, inspected_on: RESULT_DAY, outcome: 'passed' },
          now: RESULT_NOW,
        }),
      ).toMatchObject({ ok: false })
    }
    expect(await loadCaseRow(handle.db, inspectionRef(id))).toMatchObject({ state: 'scheduled' })
  })
})
