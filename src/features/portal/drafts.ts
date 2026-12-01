import { and, eq, exists, sql } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, configVersions, parcels, projectParties, projects } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { canViewApplication } from '@/features/access/queries'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { loadApplicationContext } from '@/features/applications/context'
import { createApplication } from '@/features/applications/createApplication'
import { keepStaffOnlyValues } from '@/features/applications/submitApplication'
import type { Actor } from '@/features/auth/actor'
import { getVersion } from '@/features/config/store'
import { activeHoldFor } from '@/features/enforcement/holdReads'
import type { FormBody } from '@/features/forms/formSchema'
import {
  extractFacts,
  type FieldError,
  validateSubmission,
} from '@/features/forms/validateSubmission'
import { classificationOpen } from '@/features/localOptions/evaluate'
import { getLocalOptions } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import { displayIdsFor } from '@/features/parcels/displayId'
import { hasFullRecordAccess, isActiveParty } from '@/features/projects/access'
import { createProject } from '@/features/projects/projects'
import { err, ok, type Result } from '@/types/result'

export interface PortalType {
  key: string
  label: string
  classification?: string | undefined
}

export async function listPortalTypes(db: Db, signal: AbortSignal): Promise<PortalType[]> {
  signal.throwIfAborted()
  const rows = await db
    .select()
    .from(configVersions)
    .where(and(eq(configVersions.kind, 'application_type'), eq(configVersions.status, 'published')))
  const options = await getLocalOptions(db, signal)
  const decl = loadPack().localOptions
  return rows
    .map((r) => {
      const body = r.body as ApplicationTypeBody
      return { key: r.key, label: body.label, classification: body.classification }
    })
    .filter((t) => classificationOpen(t.classification, options.values, decl))
    .sort((a, b) => a.label.localeCompare(b.label))
}

export const RETIRED_PARCEL_COPY =
  'That parcel was retired, for example by a subdivision or merger, and takes no new applications. Search for the parcel that replaced it.'

export type StartError =
  | 'unknown_parcel'
  | 'retired_parcel'
  | 'parcel_held'
  | 'not_published'
  | 'config_inconsistent'
  | 'forbidden'

function startLockKey(
  actor: Actor,
  input: { parcelId: string; applicationTypeKey: string },
): string {
  return `portal.start:${actor.userId}:${input.parcelId}:${input.applicationTypeKey}`
}

function activePartyOf(actor: Actor, projectId: typeof projects.id) {
  return exists(
    sql`(select 1 from ${projectParties} where ${projectParties.projectId} = ${projectId} and ${projectParties.userId} = ${actor.userId} and ${projectParties.removedAt} is null)`,
  )
}

async function findUnansweredDraft(
  tx: Tx,
  actor: Actor,
  input: { parcelId: string; applicationTypeKey: string },
): Promise<{ applicationId: string; number: string; projectId: string } | null> {
  const [row] = await tx
    .select({
      applicationId: applications.id,
      number: applications.number,
      projectId: applications.projectId,
    })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(
      and(
        eq(applications.createdBy, actor.userId),
        eq(applications.applicationTypeKey, input.applicationTypeKey),
        eq(applications.state, 'draft'),
        sql`${applications.values} = '{}'::jsonb`,
        eq(projects.parcelId, input.parcelId),
        hasFullRecordAccess(actor) ? undefined : activePartyOf(actor, projects.id),
      ),
    )
    .orderBy(applications.seq)
    .limit(1)
  return row ?? null
}

export async function startApplication(
  db: Db,
  actor: Actor,
  input: { parcelId: string; applicationTypeKey: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ applicationId: string; number: string; projectId: string }, StartError>> {
  signal.throwIfAborted()
  const types = await listPortalTypes(db, signal)
  const type = types.find((t) => t.key === input.applicationTypeKey)
  if (type === undefined) return err('not_published')
  return await transactionResult<
    { applicationId: string; number: string; projectId: string },
    StartError
  >(db, async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${startLockKey(actor, input)}, 0))`,
    )
    const [parcel] = await tx
      .select({ siteAddress: parcels.siteAddress, status: parcels.status })
      .from(parcels)
      .where(eq(parcels.id, input.parcelId))
    if (parcel === undefined) return err('unknown_parcel')
    if (parcel.status === 'retired') return err('retired_parcel')
    if ((await activeHoldFor(tx, input.parcelId, signal)) !== null) return err('parcel_held')
    const unanswered = await findUnansweredDraft(tx, actor, input)
    if (unanswered !== null) return ok(unanswered)
    const display = await displayIdsFor(tx, [input.parcelId])
    const where = parcel.siteAddress ?? display.get(input.parcelId) ?? 'parcel on file'
    const project = await createProject(
      tx,
      actor,
      { parcelId: input.parcelId, title: `${type.label}, ${where}` },
      signal,
    )
    if (!project.ok) return err('unknown_parcel')
    const created = await createApplication(
      tx,
      actor,
      { projectId: project.value.projectId, applicationTypeKey: input.applicationTypeKey },
      signal,
      now,
    )
    if (!created.ok) return err(created.error)
    return ok({ ...created.value, projectId: project.value.projectId })
  })
}

export type DraftError = 'not_found' | 'not_draft' | { fieldErrors: FieldError[] }

export async function saveDraftValues(
  db: Db,
  actor: Actor,
  input: { applicationId: string; values: Record<string, unknown> },
  signal: AbortSignal,
): Promise<Result<{ rowVersion: number }, DraftError>> {
  signal.throwIfAborted()
  if (!(await canViewApplication(db, actor, input.applicationId, signal))) return err('not_found')
  return await transactionResult<{ rowVersion: number }, DraftError>(db, async (tx) => {
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    const mayEdit =
      hasFullRecordAccess(actor) || (await isActiveParty(tx, actor.userId, app.projectId))
    if (!mayEdit) return err('not_found')
    if (app.state !== 'draft') return err('not_draft')
    const form = (await getVersion(tx, app.pins.form, signal))?.body as FormBody
    const checked = validateSubmission(form, input.values, {
      asStaff: hasFullRecordAccess(actor),
      partial: true,
    })
    if (!checked.ok) return err({ fieldErrors: checked.error })
    const staff = hasFullRecordAccess(actor)
    const values = staff
      ? checked.value.values
      : keepStaffOnlyValues(form, app.values, checked.value.values)
    const rowVersion = app.rowVersion + 1
    await tx
      .update(applications)
      .set({
        values,
        facts: staff ? checked.value.facts : extractFacts(form, values),
        rowVersion,
        updatedAt: new Date(),
      })
      .where(eq(applications.id, input.applicationId))
    return ok({ rowVersion })
  })
}
