import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ConfigPins } from '@/features/config/bindings'
import { CONDITIONS_BODY, FEE_BODY, FORM_BODY, TEMPLATE_BODY } from '@/test/configFixtures'
import type { TestDb } from '@/test/db'

export const SEED_ACTOR = '00000000-0000-4000-8000-000000000001'

export interface ConfigSeed {
  kind: string
  key: string
  version: number
  status: 'draft' | 'published' | 'superseded'
  publishedAt: Date | null
  body: unknown
}

export interface FiledApplicationSeed {
  pins: ConfigPins
  typeKey: string
  number: string
  snapshot: unknown
}

export async function insertedId(db: Db, text: ReturnType<typeof sql>): Promise<string> {
  const [row] = (await db.execute(text)).rows as { id: string }[]
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'insert returned no id')
  return row.id
}

export async function insertConfigVersion(handle: TestDb, seed: ConfigSeed): Promise<string> {
  const { kind, key, version, status, publishedAt, body } = seed
  return await insertedId(
    handle.db,
    sql`insert into config_versions (kind, key, version, status, body, created_by, published_at)
      values (${kind}, ${key}, ${version}, ${status}, ${JSON.stringify(body)}::jsonb, ${SEED_ACTOR},
        ${publishedAt === null ? null : publishedAt.toISOString()})
      returning id`,
  )
}

async function publishedVersion(handle: TestDb, kind: string, body: { key: string }) {
  return await insertConfigVersion(handle, {
    kind,
    key: body.key,
    version: 1,
    status: 'published',
    publishedAt: new Date('2027-03-01T12:00:00Z'),
    body,
  })
}

export async function seedApplicationType(
  handle: TestDb,
  type: ApplicationTypeBody,
): Promise<ConfigPins> {
  return {
    applicationType: await publishedVersion(handle, 'application_type', type),
    form: await publishedVersion(handle, 'form', FORM_BODY),
    feeSchedule: await publishedVersion(handle, 'fee_schedule', FEE_BODY),
    conditionLibrary: await publishedVersion(handle, 'condition_library', CONDITIONS_BODY),
    checklists: [],
    templates: [await publishedVersion(handle, 'template', TEMPLATE_BODY)],
  }
}

export async function seedProject(db: Db): Promise<string> {
  const parcelId = await insertedId(
    db,
    sql`insert into parcels (status) values ('active') returning id`,
  )
  return await insertedId(
    db,
    sql`insert into projects (parcel_id, title, created_by)
      values (${parcelId}, 'Garage addition', ${SEED_ACTOR}) returning id`,
  )
}

export async function seedFiledApplication(
  handle: TestDb,
  seed: FiledApplicationSeed,
): Promise<string> {
  const projectId = await seedProject(handle.db)
  const snapshot = seed.snapshot === null ? null : JSON.stringify(seed.snapshot)
  return await insertedId(
    handle.db,
    sql`insert into applications
        (project_id, number, application_type_key, config_pins, state, applicability, created_by)
      values (${projectId}, ${seed.number}, ${seed.typeKey}, ${JSON.stringify(seed.pins)}::jsonb,
        'under_review', ${snapshot}::jsonb, ${SEED_ACTOR})
      returning id`,
  )
}
