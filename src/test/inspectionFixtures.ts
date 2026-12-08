import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Role } from '@/constants/roles'
import type { Db } from '@/db/client'
import { applications, inspections, projectParties } from '@/db/schema'
import { type Actor, loadActor } from '@/features/auth/actor'
import type { ConfigPins } from '@/features/config/bindings'
import { getVersion } from '@/features/config/store'
import { bookingFor } from '@/features/inspections/booking'
import type { ChecklistBody } from '@/features/inspections/checklistSchema'
import {
  inspectionLifecycleOf,
  inspectionLinkKindOf,
} from '@/features/inspections/inspectionLifecycle'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { categoryOfState, withState } from '@/test/caseStates'
import { makeUser } from '@/test/factories'
import { issuedByMove } from '@/test/issuedByMove'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const INSPECTION_NOW = new Date('2027-07-01T14:00:00Z')
const ISSUED = { issuedOn: '2027-06-20', now: INSPECTION_NOW }

export interface InspectionWorld {
  world: PermitWorld
  inspector: Actor
  otherInspector: Actor
  official: Actor
  finance: Actor
  stranger: Actor
  trade: { applicationId: string; number: string }
  building: { applicationId: string; number: string }
}

export async function setupInspectionWorld(db: Db): Promise<InspectionWorld> {
  const world = await setupPermitWorld(db, {
    starters: ['nh.starter.electrical', 'nh.starter.building'],
  })
  const patch = { state: 'issued' as const, issuedOn: ISSUED.issuedOn }
  const trade = await makeApplication(db, world, patch, INSPECTION_NOW, 'EL')
  const building = await makeApplication(db, world, patch, INSPECTION_NOW, 'BP')
  return {
    world,
    inspector: await staffActor(db, 'inspector'),
    otherInspector: await staffActor(db, 'inspector'),
    official: await actorWithRoles(db, ['staff', 'inspector']),
    finance: await staffActor(db, 'finance'),
    stranger: await staffActor(db, 'applicant'),
    trade,
    building,
  }
}

async function actorWithRoles(db: Db, roles: Role[]): Promise<Actor> {
  const actor = await loadActor(db, await makeUser(db, { roles }), signal)
  if (actor === null) throw new AppError(ErrorIds.DB_INVARIANT, 'actor not loadable')
  return actor
}

export async function newIssuedPermit(
  db: Db,
  w: InspectionWorld,
  typeKey: 'EL' | 'BP',
): Promise<{ applicationId: string; number: string }> {
  return await issuedByMove(db, w.world, { ...ISSUED, typeKey })
}

export async function checklistIdFor(
  db: Db,
  applicationId: string,
  inspectionType: string,
): Promise<string> {
  const [app] = await db.select().from(applications).where(eq(applications.id, applicationId))
  const pins = app?.configPins as ConfigPins
  for (const id of pins.checklists) {
    const version = await getVersion(db, id, signal)
    if ((version?.body as ChecklistBody).inspectionType === inspectionType) return id
  }
  throw new AppError(ErrorIds.DB_INVARIANT, 'no checklist pinned', { inspectionType })
}

function cancelledWithReason(
  patch: Partial<typeof inspections.$inferInsert>,
): Partial<typeof inspections.$inferInsert> {
  return patch.state === 'cancelled' ? { cancelReason: 'staff', ...patch } : patch
}

export async function insertInspection(
  db: Db,
  applicationId: string,
  inspectionType: string,
  patch: Partial<typeof inspections.$inferInsert> = {},
): Promise<string> {
  const checklistVersionId = await checklistIdFor(db, applicationId, inspectionType)
  const [row] = await db
    .insert(inspections)
    .values({
      applicationId,
      checklistVersionId,
      bookingStatus: bookingFor(categoryOfState('inspection', patch.state ?? 'requested')),
      inspectionType,
      isFinal: inspectionType === 'final',
      channel: 'phone',
      contactName: 'Pat Contact',
      ...cancelledWithReason(patch),
      ...withState('inspection', patch.state ?? 'requested'),
    })
    .returning({ id: inspections.id })
  return await pinnedAndLinked(db, row?.id ?? '', applicationId)
}

export async function pinnedAndLinked(
  db: Db,
  inspectionId: string,
  applicationId: string,
): Promise<string> {
  const lifecycle = inspectionLifecycleOf()
  await db.transaction(async (tx) => {
    await tx
      .update(inspections)
      .set({ lifecycleKey: lifecycle.key, lifecycleVersion: lifecycle.version })
      .where(eq(inspections.id, inspectionId))
    await linkCases(tx, {
      linkKind: inspectionLinkKindOf().key,
      from: { kind: 'inspection', id: inspectionId },
      to: { kind: 'application', id: applicationId },
      targetTransitionId: null,
      createdOn: '2027-06-20' as CivilDate,
    })
  })
  return inspectionId
}

export async function addUnclaimedContractor(
  db: Db,
  projectId: string,
  email: string,
): Promise<void> {
  await db.insert(projectParties).values({
    projectId,
    userId: null,
    email,
    name: 'Unclaimed Contractor',
    role: 'contractor',
    addedBy: projectId,
  })
}

export const civil = (s: string): CivilDate => s as CivilDate

export const RESULT_NOW = new Date('2027-07-07T18:00:00Z')

export async function scheduledInspection(
  db: Db,
  inspector: Actor,
  applicationId: string,
  inspectionType: string,
  patch: Partial<typeof inspections.$inferInsert> = {},
): Promise<string> {
  return await insertInspection(db, applicationId, inspectionType, {
    ...withState('inspection', 'scheduled'),
    inspectorUserId: inspector.userId,
    scheduledDate: '2027-07-07',
    startMinute: nextSlotOffset(),
    durationMinutes: 60,
    ...patch,
  })
}

let slotOffset = 0
function nextSlotOffset(): number {
  slotOffset += 1
  return 1000 + slotOffset
}

export async function bareInspection(
  db: Db,
  applicationId: string,
  patch: Partial<typeof inspections.$inferInsert> = {},
): Promise<string> {
  const [app] = await db.select().from(applications).where(eq(applications.id, applicationId))
  const status = patch.state ?? 'requested'
  const [row] = await db
    .insert(inspections)
    .values({
      applicationId,
      checklistVersionId: (app?.configPins as ConfigPins).applicationType,
      inspectionType: 'framing',
      isFinal: false,
      channel: 'phone',
      contactName: 'Pat Contact',
      bookingStatus: bookingFor(categoryOfState('inspection', status)),
      ...cancelledWithReason(patch),
      ...withState('inspection', status),
    })
    .returning({ id: inspections.id })
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'inspection not inserted')
  return await pinnedAndLinked(db, row.id, applicationId)
}

export async function slotInspection(
  db: Db,
  applicationId: string,
  inspectorUserId: string,
  slot: { date: string; startMinute: number },
): Promise<string> {
  return await bareInspection(db, applicationId, {
    ...withState('inspection', 'scheduled'),
    inspectorUserId,
    scheduledDate: slot.date,
    startMinute: slot.startMinute,
    durationMinutes: 60,
  })
}

export async function passingItems(
  db: Db,
  applicationId: string,
  inspectionType: string,
): Promise<{ itemKey: string; outcome: 'pass' }[]> {
  const checklistId = await checklistIdFor(db, applicationId, inspectionType)
  const version = await getVersion(db, checklistId, signal)
  return (version?.body as ChecklistBody).items.map((i) => ({
    itemKey: i.key,
    outcome: 'pass' as const,
  }))
}
