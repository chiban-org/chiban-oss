import { eq } from 'drizzle-orm'
import type { Db, DbOrTx } from '@/db/client'
import { applications, noticeLocations, parcels, projects } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import type { NoticeRequirementRule } from '@/features/packs/schema'
import { err, ok, type Result } from '@/types/result'

export function requiresPropertyLocation(
  rules: readonly Pick<NoticeRequirementRule, 'requiresPropertyLocation'>[],
): boolean {
  return rules.some((r) => r.requiresPropertyLocation === true)
}

export type PropertyLocationError = 'forbidden' | 'not_found' | 'cross_streets_required'

export async function noticeLocationOf(db: DbOrTx, applicationId: string) {
  const [row] = await db
    .select()
    .from(noticeLocations)
    .where(eq(noticeLocations.applicationId, applicationId))
  return row ?? null
}

export async function recordPropertyLocation(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    geographicDescription: string | null
    crossStreets: string
    atIntersection: boolean
  },
  signal: AbortSignal,
): Promise<Result<void, PropertyLocationError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  const crossStreets = input.crossStreets.trim()
  if (crossStreets === '') return err('cross_streets_required')
  if ((await loadApplicationContext(db, input.applicationId, signal)) === null) {
    return err('not_found')
  }
  const description = input.geographicDescription?.trim() ?? ''
  const values = {
    geographicDescription: description === '' ? null : description,
    crossStreets,
    atIntersection: input.atIntersection,
    recordedBy: actor.userId,
    recordedAt: new Date(),
  }
  await db
    .insert(noticeLocations)
    .values({ applicationId: input.applicationId, ...values })
    .onConflictDoUpdate({ target: noticeLocations.applicationId, set: values })
  await writeAudit(
    db,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'notice.property_location',
      entityType: 'application',
      entityId: input.applicationId,
      after: values,
    },
    signal,
  )
  return ok(undefined)
}

export function propertyLocationText(
  siteAddress: string,
  location: { geographicDescription: string | null; crossStreets: string; atIntersection: boolean },
): string {
  const place = location.geographicDescription ?? siteAddress
  const streets = location.atIntersection
    ? `at the intersection of ${location.crossStreets}`
    : `between ${location.crossStreets}`
  return `${place}, ${streets}`
}

async function siteAddressOf(db: DbOrTx, applicationId: string): Promise<string> {
  const [row] = await db
    .select({ address: parcels.siteAddress })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .leftJoin(parcels, eq(parcels.id, projects.parcelId))
    .where(eq(applications.id, applicationId))
  return row?.address ?? ''
}

export async function noticePlaceRecorded(db: DbOrTx, applicationId: string): Promise<boolean> {
  const location = await noticeLocationOf(db, applicationId)
  if (location === null) return false
  if ((location.geographicDescription ?? '').trim() !== '') return true
  return (await siteAddressOf(db, applicationId)).trim() !== ''
}

export async function noticePropertyLocation(db: DbOrTx, applicationId: string): Promise<string> {
  const location = await noticeLocationOf(db, applicationId)
  if (location === null) return ''
  return propertyLocationText(await siteAddressOf(db, applicationId), location)
}

export async function letterPropertyLocation(db: DbOrTx, applicationId: string): Promise<string> {
  const recorded = await noticePropertyLocation(db, applicationId)
  return recorded === '' ? (await siteAddressOf(db, applicationId)).trim() : recorded
}
