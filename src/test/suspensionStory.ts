import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { fileApplication, PARITY_TYPE } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { BLOWER_DOOR } from '@/test/documentItemFixtures'
import { bookScheduledSlot } from '@/test/inspectionSlots'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_SUSPENSION_HOLD_PACK } from '@/test/packs/xx/suspensionHold'
import { submitPanelForm } from '@/test/panelForm'

export const SUSPENSION_VARIANTS = ['state', 'hold'] as const
export type SuspensionVariant = (typeof SUSPENSION_VARIANTS)[number]

export const SUSPENDED_ON = '2027-03-20'

const packOf = (variant: SuspensionVariant): StatePack =>
  variant === 'state' ? XX_PACK : XX_SUSPENSION_HOLD_PACK

export async function setupSuspensionWorld(
  db: Db,
  variant: SuspensionVariant,
): Promise<AppLifecycleWorld> {
  const world = await setupAppLifecycleWorld(db, packOf(variant))
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    PARITY_TYPE,
    appTypeBody({
      key: PARITY_TYPE,
      prefix: PARITY_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision'],
      documents: [BLOWER_DOOR],
      workflow: { substeps: [], closesOn: 'certificate_of_occupancy', reviewRequired: false },
    }),
  )
  return world
}

function refused(step: string, error: unknown): never {
  throw new AppError(ErrorIds.DB_INVARIANT, `${step} refused: ${JSON.stringify(error)}`)
}

export async function issuedPermit(db: Db, world: AppLifecycleWorld): Promise<string> {
  const { applicationId: id } = await makeApplication(db, world, {}, at('2027-03-01'), PARITY_TYPE)
  await fileApplication(db, world, id, '2027-03-01')
  const mover = applicationMover(db, world)
  const steps = [
    { purpose: 'complete', on: '2027-03-05' },
    { purpose: 'decide', on: '2027-03-10', outcome: 'approved' },
    { purpose: 'issue', on: '2027-03-12' },
  ] as const
  for (const { on, ...request } of steps) {
    const moved = await mover.move(id, world.staff, request, on)
    if (!moved.ok) refused(request.purpose, moved.error)
  }
  return id
}

export async function suspendedPermit(
  db: Db,
  world: AppLifecycleWorld,
  variant: SuspensionVariant,
): Promise<string> {
  const id = await issuedPermit(db, world)
  await bookScheduledSlot(db, id, world.staff.userId)
  if (variant === 'state') {
    const moved = await applicationMover(db, world).move(
      id,
      SYSTEM_ACTOR,
      { purpose: 'suspend' },
      SUSPENDED_ON,
    )
    if (!moved.ok) refused('suspend', moved.error)
    return id
  }
  const held = await submitPanelForm(
    db,
    world.staff,
    { kind: 'application', id },
    'suspend_by_hold',
    { acted_on: SUSPENDED_ON },
    at(SUSPENDED_ON),
  )
  if (!held.ok) refused('suspend_by_hold', held.error)
  return id
}
