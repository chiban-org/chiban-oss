import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { caseHolds } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import type { StatePack } from '@/features/packs/schema'
import { saveAndPublish } from '@/test/configFixtures'
import { openHookCase } from '@/test/hookWorld'
import { type LifecycleWorld, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import {
  XX_HOLD_MODEL_PACK,
  XX_HOLD_MODEL_TYPE,
  XX_HOLD_MODEL_TYPE_KEY,
} from '@/test/packs/xx/holdModel'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

export const atDay = (day: string) => new Date(`${day}T16:00:00Z`)
export const appRef = (id: string): CaseRef => ({ kind: 'application', id })

export interface HoldModelWorld {
  db: Db
  world: LifecycleWorld
  open(receivedOn?: string): Promise<string>
  moveOn(app: string, transitionKey: string, date: string): ReturnType<typeof submitPanelForm>
  holdRows(
    app: string,
  ): Promise<{ holdKind: string; placedOn: string; releasedOn: string | null }[]>
  clockOf(app: string, ruleKey: string): Promise<{ id: string; status: string; currentDue: string }>
  sweepInOwnTransaction(day: string): ReturnType<typeof sweepLifecycleOutcomes>
}

export async function setupHoldModelWorld(
  db: Db,
  pack: StatePack = XX_HOLD_MODEL_PACK,
): Promise<HoldModelWorld> {
  const world = await setupLifecycleWorld(db, pack)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    XX_HOLD_MODEL_TYPE_KEY,
    XX_HOLD_MODEL_TYPE,
  )
  const moveOn = (app: string, transitionKey: string, date: string) =>
    submitPanelForm(db, world.staff, appRef(app), transitionKey, { acted_on: date }, atDay(date))
  return {
    db,
    world,
    async open(receivedOn = '2027-04-01') {
      const app = (await openHookCase(db, world, receivedOn, XX_HOLD_MODEL_TYPE_KEY)).id
      await moveOn(app, 'open_case', receivedOn)
      return app
    },
    moveOn,
    async holdRows(app) {
      return await db
        .select({
          holdKind: caseHolds.holdKind,
          placedOn: caseHolds.placedOn,
          releasedOn: caseHolds.releasedOn,
        })
        .from(caseHolds)
        .where(eq(caseHolds.caseId, app))
        .orderBy(caseHolds.placedOn, caseHolds.holdKind)
    },
    async clockOf(app, ruleKey) {
      const row = (await clocksForCase(db, appRef(app))).filter((c) => c.ruleKey === ruleKey).at(-1)
      return { id: row?.id ?? '', status: row?.status ?? '', currentDue: row?.currentDue ?? '' }
    },
    sweepInOwnTransaction(day) {
      return db.transaction((tx) =>
        sweepLifecycleOutcomes(tx, day as CivilDate, new AbortController().signal, atDay(day)),
      )
    },
  }
}
