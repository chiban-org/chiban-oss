import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { createApplication } from '@/features/applications/createApplication'
import { CORE_STATE_CATEGORY, CORE_STATES } from '@/features/applications/states'
import type { Actor } from '@/features/auth/actor'
import { adoptStarter } from '@/features/config/adoptStarter'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { createProject } from '@/features/projects/projects'
import { appTypeBody, publishBuildingSupport, saveAndPublish } from '@/test/configFixtures'
import { makeParcel, seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal

export interface PermitWorld {
  admin: Actor
  staff: Actor
  reviewer: Actor
  applicant: Actor
  parcelId: string
  projectId: string
}

export interface WorldOptions {
  starters?: string[]
  buildingType?: Partial<ApplicationTypeBody>
}

export async function setupPermitWorld(db: Db, options: WorldOptions = {}): Promise<PermitWorld> {
  await seedParcelWorld(db)
  const admin = await staffActor(db, 'admin')
  await publishBuildingSupport(db, admin)
  await saveAndPublish(db, admin, 'application_type', 'BP', appTypeBody(options.buildingType))
  for (const starter of options.starters ?? []) {
    const adopted = await adoptStarter(db, admin, starter, signal)
    if (!adopted.ok)
      throw new AppError(
        ErrorIds.DB_INVARIANT,
        `starter ${starter} failed: ${JSON.stringify(adopted.error)}`,
      )
  }
  const staff = await staffActor(db, 'staff')
  const reviewer = await staffActor(db, 'reviewer')
  const applicant = await staffActor(db, 'applicant')
  const parcelId = await makeParcel(db, [{ format: 'gis12', value: '007001000000' }])
  const project = await createProject(db, applicant, { parcelId, title: 'Garage addition' }, signal)
  if (!project.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'project failed')
  return { admin, staff, reviewer, applicant, parcelId, projectId: project.value.projectId }
}

export type ApplicationPatch = Partial<
  Omit<typeof applications.$inferInsert, 'state' | 'stateCategory'>
> & {
  state?: string
}

export interface MadeApplication {
  applicationId: string
  number: string
}

async function categoryOf(
  db: Db,
  applicationId: string,
  state: string,
): Promise<{ stateCategory: StateCategory }> {
  const [row] = await db
    .select({ key: applications.lifecycleKey, version: applications.lifecycleVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const pinned =
    row?.key == null || row.version == null || state === PRE_FILING_STATE
      ? null
      : pinnedLifecycle(loadPack(), row.key, row.version)
  if (pinned !== null) return { stateCategory: stateOf(pinned, state).category }
  const core = CORE_STATES.find((s) => s === state)
  if (core === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `unknown state ${state}`)
  return { stateCategory: CORE_STATE_CATEGORY[core] }
}

export async function makeApplication(
  db: Db,
  world: PermitWorld,
  patch: ApplicationPatch = {},
  now: Date = new Date('2027-03-02T15:00:00Z'),
  typeKey = 'BP',
): Promise<MadeApplication> {
  const made = await createApplication(
    db,
    world.applicant,
    { projectId: world.projectId, applicationTypeKey: typeKey },
    signal,
    now,
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `application failed: ${made.error}`)
  if (Object.keys(patch).length > 0) {
    const { state, ...rest } = patch
    const stateCategory =
      state === undefined ? {} : await categoryOf(db, made.value.applicationId, state)
    await db
      .update(applications)
      .set({ ...rest, ...(state === undefined ? {} : { state }), ...stateCategory })
      .where(eq(applications.id, made.value.applicationId))
  }
  return made.value
}
