import type { Db } from '@/db/client'
import { applicationParcels } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeParcel } from '@/test/parcels'
import { XX_DOWN_ZONING, XX_DOWN_ZONING_PACK } from './caseFactsConsent'

const TYPE = 'DZ'

export async function setupConsentWorld(db: Db): Promise<AppLifecycleWorld> {
  const world = await setupAppLifecycleWorld(db, XX_DOWN_ZONING_PACK)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    TYPE,
    appTypeBody({
      key: TYPE,
      label: TYPE,
      prefix: TYPE,
      classification: XX_DOWN_ZONING,
      bindings: [],
      payTiming: 'at_approval',
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  return world
}

export async function downZoningCase(db: Db, world: AppLifecycleWorld): Promise<CaseRef> {
  const made = await makeApplication(db, world, { state: 'under_review' }, at('2027-03-02'), TYPE)
  return { kind: 'application', id: made.applicationId }
}

export async function withSecondParcel(
  db: Db,
  world: AppLifecycleWorld,
  target: CaseRef,
): Promise<string> {
  const second = await makeParcel(db, [{ format: 'gis12', value: '009006000000' }])
  await db
    .insert(applicationParcels)
    .values([
      { applicationId: target.id, parcelId: world.parcelId, addedBy: world.admin.userId },
      { applicationId: target.id, parcelId: second, addedBy: world.admin.userId },
    ])
    .onConflictDoNothing()
  return second
}
