import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import type {
  DeciderRef,
  MoveError,
  MoveRecord,
  MoveVia,
  SweepResult,
} from '@/features/lifecycle/runner/types'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { ReservedActor } from '@/features/packs/schema/lifecycle'
import { clocksDailyJob, markOverdue } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeApplication } from '@/test/applicationFixtures'
import { type BoardWorld, boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import {
  XX_LIFECYCLE,
  XX_SR_CLASSIFICATION_KEY,
  XX_SR_TYPE,
  XX_SR_TYPE_KEY,
} from '@/test/packs/xx/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'

const signal = new AbortController().signal

export interface LifecycleWorld extends BoardWorld {
  landBoardId: string
  reviewPanelId: string
}

export async function setupLifecycleWorld(
  db: Db,
  pack: StatePack = XX_LIFECYCLE,
): Promise<LifecycleWorld> {
  setActivePackForTest(pack)
  const world = await setupBoardWorld(db, { pack, classificationKey: XX_SR_CLASSIFICATION_KEY })
  await saveAndPublish(db, world.admin, 'application_type', XX_SR_TYPE_KEY, XX_SR_TYPE)
  return {
    ...world,
    landBoardId: await boardIdOf(db, 'land_board'),
    reviewPanelId: await boardIdOf(db, 'review_panel'),
  }
}

export async function makeSiteReview(
  db: Db,
  world: LifecycleWorld,
  now: Date = new Date('2027-03-02T15:00:00Z'),
): Promise<{ applicationId: string }> {
  return await makeApplication(db, world, {}, now, XX_SR_TYPE_KEY)
}

export async function submitAsApplicant(
  db: Db,
  world: LifecycleWorld,
  applicationId: string,
  now: Date = new Date('2027-03-02T15:00:00Z'),
) {
  const app = await loadApplicationContext(db, applicationId, signal)
  return await submitApplication(
    db,
    world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    now,
  )
}

export async function openSiteReview(
  db: Db,
  world: LifecycleWorld,
  receivedOn: string,
): Promise<CaseRef> {
  const now = new Date(`${receivedOn}T12:00:00Z`)
  const { applicationId } = await makeSiteReview(db, world, now)
  const submitted = await submitAsApplicant(db, world, applicationId, now)
  if (!submitted.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `submit failed: ${JSON.stringify(submitted.error)}`)
  }
  return { kind: 'application', id: applicationId }
}

export async function eventRows(db: Db, ref: CaseRef): Promise<string[][]> {
  return (await caseEventsFor(db, ref)).map((e) => [e.key, e.effectiveOn, e.source])
}

export async function transitionRows(db: Db, ref: CaseRef): Promise<(string | null)[][]> {
  return (await caseTransitionsFor(db, ref)).map((t) => [
    t.transitionKey,
    t.fromState,
    t.toState,
    t.outcome,
    t.stepType,
    t.effectiveOn,
  ])
}

export async function clockRows(db: Db, ref: CaseRef): Promise<(string | null)[][]> {
  return (await clocksForCase(db, ref)).map((c) => [
    c.ruleKey,
    c.startDate,
    c.computedDue,
    c.rolledFrom,
    c.currentDue,
    c.status,
    c.metOn,
  ])
}

export function defaultDecider(world: LifecycleWorld, actor: string): DeciderRef {
  if (actor === 'land_board') return { kind: 'body', boardId: world.landBoardId }
  if (actor === 'review_panel') return { kind: 'body', boardId: world.reviewPanelId }
  if (actor === 'official') return { kind: 'person', userId: world.staff.userId }
  return { kind: 'reserved', actor: actor as ReservedActor }
}

export function at16(day: string): Date {
  return new Date(`${day}T16:00:00Z`)
}

export async function moveBy(
  db: Db,
  world: LifecycleWorld,
  by: { recordedBy: AnyActor; decidedBy?: DeciderRef; now?: Date },
  step: {
    ref: CaseRef
    transitionKey: string
    payload: Record<string, unknown>
    effectiveOn: string
    via?: MoveVia
  },
): Promise<Result<MoveRecord, MoveError>> {
  const row = await loadCaseRow(db, step.ref)
  const transition = loadPack()
    .lifecycles?.find((l) => l.key === row?.lifecycleKey && l.version === row.lifecycleVersion)
    ?.transitions.find((t) => t.key === step.transitionKey)
  if (row === null || transition === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no transition ${step.transitionKey}`)
  }
  const def = STEP_TYPES[transition.action.type]
  const only = def.outcomes(transition.action)
  const outcome = only !== null && only.length === 1 ? { outcome: only[0] } : {}
  const payload = { [def.dateKey]: step.effectiveOn, ...outcome, ...step.payload }
  return await db.transaction((tx) =>
    runMove(
      tx,
      {
        case: step.ref,
        transitionKey: step.transitionKey,
        expectedRowVersion: row.rowVersion,
        payload,
        effectiveOn: step.effectiveOn as CivilDate,
        decidedBy: by.decidedBy ?? defaultDecider(world, transition.actors[0] ?? 'official'),
        recordedBy: by.recordedBy,
        ...(step.via === undefined ? {} : { via: step.via }),
      },
      signal,
      by.now ?? at16(step.effectiveOn),
    ),
  )
}

export async function move(
  db: Db,
  world: LifecycleWorld,
  ref: CaseRef,
  transitionKey: string,
  payload: Record<string, unknown>,
  effectiveOn: string,
  decidedBy?: DeciderRef,
): Promise<Result<MoveRecord, MoveError>> {
  return await moveBy(
    db,
    world,
    { recordedBy: world.staff, ...(decidedBy === undefined ? {} : { decidedBy }) },
    { ref, transitionKey, payload, effectiveOn },
  )
}

export async function sweep(db: Db, day: string): Promise<SweepResult> {
  return await db.transaction(async (tx) => {
    await markOverdue(tx, day as CivilDate)
    return await sweepLifecycleOutcomes(tx, day as CivilDate, signal, at16(day))
  })
}

export async function runClocksDaily(db: Db, day: string) {
  return await runJob(db, clocksDailyJob, { today: day as CivilDate }, signal)
}

export async function recordedAtOf(db: Db, ref: CaseRef, transitionKey: string) {
  const rows = await caseTransitionsFor(db, ref)
  const row = rows.find((t) => t.transitionKey === transitionKey)
  return {
    effectiveOn: row?.effectiveOn,
    recordedAt: row?.recordedAt.toISOString(),
    firedOn: row?.firedOn,
  }
}
