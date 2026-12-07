import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { createApplication } from '@/features/applications/createApplication'
import { attestationHash } from '@/features/applications/submitApplication'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { createProject } from '@/features/projects/projects'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import {
  XX_AREAS,
  XX_ETJ_RELEASE,
  XX_PLAT,
  XX_PLAT_DECISION,
  XX_RELEASE_DEADLINE,
} from '@/test/packs/xx/areas'
import { makeParcel } from '@/test/parcels'

const signal = new AbortController().signal

export const PLAT_TYPE = 'PLAT'
export const RELEASE_TYPE = 'ETJR'
export const BUILDING_TYPE = 'BP'
export const ATTESTATION = attestationHash('I attest the information is true.')
export const FORM_VALUES = { classification: 'residential' }

export interface AreaWorld extends AppLifecycleWorld {
  etjParcel: string
  plainParcel: string
  etjProject: string
}

async function publishType(
  db: Db,
  admin: AppLifecycleWorld['admin'],
  key: string,
  bound: { classification: string; rule: string },
) {
  const { classification, rule } = bound
  await saveAndPublish(
    db,
    admin,
    'application_type',
    key,
    appTypeBody({
      key,
      label: key,
      prefix: key,
      classification,
      bindings: [rule],
      payTiming: 'at_approval',
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

export async function setupAreaWorld(db: Db): Promise<AreaWorld> {
  const world = await setupAppLifecycleWorld(db, XX_AREAS)
  await publishType(db, world.admin, PLAT_TYPE, { classification: XX_PLAT, rule: XX_PLAT_DECISION })
  await publishType(db, world.admin, RELEASE_TYPE, {
    classification: XX_ETJ_RELEASE,
    rule: XX_RELEASE_DEADLINE,
  })
  const etjParcel = await makeParcel(db, [{ format: 'gis12', value: '009004000000' }])
  const plainParcel = await makeParcel(db, [{ format: 'gis12', value: '009005000000' }])
  const project = await createProject(
    db,
    world.applicant,
    { parcelId: etjParcel, title: 'Lots on the ridge' },
    signal,
  )
  if (!project.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'project failed')
  return { ...world, etjParcel, plainParcel, etjProject: project.value.projectId }
}

export async function draftOn(
  db: Db,
  world: AreaWorld,
  typeKey: string,
  day: string,
): Promise<string> {
  const made = await createApplication(
    db,
    world.applicant,
    { projectId: world.etjProject, applicationTypeKey: typeKey },
    signal,
    at(day),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `draft failed: ${made.error}`)
  return made.value.applicationId
}

export async function areaOf(db: Db, applicationId: string): Promise<string | null> {
  const [row] = await db
    .select({ area: applications.areaKey })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.area ?? null
}

export async function clockOf(db: Db, applicationId: string, ruleKey: string) {
  const rows = await clocksForCase(db, { kind: 'application', id: applicationId })
  return rows.find((c) => c.ruleKey === ruleKey)
}
