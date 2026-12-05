import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import { type BoardWorld, boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import {
  XX_LIFECYCLE,
  XX_SR_CLASSIFICATION_KEY,
  XX_SR_TYPE,
  XX_SR_TYPE_KEY,
} from '@/test/packs/xx/lifecycle'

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
