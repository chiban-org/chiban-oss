import type { Db } from '@/db/client'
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
): Promise<{ applicationId: string }> {
  return await makeApplication(db, world, {}, new Date('2027-03-02T15:00:00Z'), XX_SR_TYPE_KEY)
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
