import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clockAdjustments } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkPrerequisite } from '@/features/lifecycle/links/prerequisite'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import type { CivilDate } from '@/types/civilDate'
import { XX_WETLANDS_FOR, XX_WETLANDS_PERMIT, XX_ZONING_PERMIT } from '../wetlandPrerequisite'
import { XX_CT_DECISION_KEY, XX_LINKED_FLOOR } from './clockEventsBounds'

const signal = new AbortController().signal

export interface LinkedFloorWorld {
  world: AppLifecycleWorld
  wetlands: CaseRef
  zoning: CaseRef
}

export async function publishType(
  db: Db,
  world: AppLifecycleWorld,
  type: { key: string; classification: string; bindings: string[] },
) {
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    type.key,
    appTypeBody({
      ...type,
      prefix: type.key,
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

export async function underReview(
  db: Db,
  world: AppLifecycleWorld,
  typeKey: string,
): Promise<CaseRef> {
  const made = await makeApplication(
    db,
    world,
    { state: 'under_review' },
    at('2027-06-01'),
    typeKey,
  )
  return { kind: 'application', id: made.applicationId }
}

export async function setupLinkedFloor(
  db: Db,
  pack: StatePack = XX_LINKED_FLOOR,
): Promise<LinkedFloorWorld> {
  const world = await setupAppLifecycleWorld(db, pack)
  await publishType(db, world, { key: 'WET', classification: XX_WETLANDS_PERMIT, bindings: [] })
  await publishType(db, world, {
    key: 'ZON',
    classification: XX_ZONING_PERMIT,
    bindings: [XX_CT_DECISION_KEY],
  })
  const wetlands = await underReview(db, world, 'WET')
  const zoning = await underReview(db, world, 'ZON')
  await db.transaction((tx) =>
    linkPrerequisite(
      tx,
      {
        linkKind: XX_WETLANDS_FOR,
        dependent: zoning,
        prerequisite: wetlands,
        on: '2027-06-02' as CivilDate,
      },
      signal,
    ),
  )
  return { world, wetlands, zoning }
}

export async function zoningClock(db: Db, zoning: CaseRef) {
  const found = (await clocksForCase(db, zoning)).find((c) => c.ruleKey === XX_CT_DECISION_KEY)
  if (found === undefined) return null
  const adjustments = await db
    .select({ kind: clockAdjustments.kind, days: clockAdjustments.days })
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, found.id))
  return { currentDue: found.currentDue, adjustments: adjustments.map((a) => [a.kind, a.days]) }
}
