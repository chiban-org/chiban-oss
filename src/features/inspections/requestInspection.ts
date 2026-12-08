import { and, eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, inspections, projects } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { applicationVisibleTo } from '@/features/access/predicates'
import { isProjectParty } from '@/features/access/queries'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { mayActOnApplication } from '@/features/authz/classificationScope'
import { bookingFor } from '@/features/inspections/booking'
import { inspectableTypes, typeTaken } from '@/features/inspections/eligibility'
import { openInspectionCase, pinnedInspectionColumns } from '@/features/inspections/inspectionCase'
import { getInspectionSettings } from '@/features/inspections/inspectionSettings'
import { reinspectableFailureIds } from '@/features/inspections/lookup'
import { permitIsSuspended } from '@/features/inspections/permitSuspension'
import { schedulingDates } from '@/features/inspections/slots'
import { isOpenStanding, standingOf } from '@/features/inspections/standing'
import {
  PORTAL_PARTY_ROLES,
  type RequestInspectionError,
  type RequestInspectionInput,
} from '@/features/inspections/types'
import { isIssuedApplication } from '@/features/lifecycle/applicationStanding'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { linkRecordToParcel } from '@/features/parcels/recordLinks'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export interface RequestDeps {
  now?: Date
}

async function checkReinspection(
  tx: Tx,
  input: RequestInspectionInput,
  inspectionType: string,
): Promise<RequestInspectionError | null> {
  if (input.reinspectionOf === undefined) {
    return await typeTaken(tx, input.applicationId, inspectionType)
  }
  const [previous] = await tx
    .select()
    .from(inspections)
    .where(eq(inspections.id, input.reinspectionOf))
  const sameRecord =
    previous?.applicationId === input.applicationId && previous.inspectionType === inspectionType
  if (!sameRecord || standingOf(previous) !== 'failed') return 'reinspection_not_failed'
  const followUps = await tx
    .select({ stateCategory: inspections.stateCategory, cancelReason: inspections.cancelReason })
    .from(inspections)
    .where(eq(inspections.reinspectionOf, previous.id))
  if (followUps.some((r) => isOpenStanding(standingOf(r)))) {
    return 'reinspection_open'
  }
  if (followUps.some((r) => standingOf(r) !== 'cancelled')) return 'reinspection_exists'
  const latest = await reinspectableFailureIds(tx, input.applicationId)
  return latest.has(previous.id) ? null : 'reinspection_superseded'
}

export async function requestInspection(
  db: Db,
  actor: Actor,
  input: RequestInspectionInput,
  signal: AbortSignal,
  deps: RequestDeps = {},
): Promise<Result<{ inspectionId: string }, RequestInspectionError>> {
  signal.throwIfAborted()
  const now = deps.now ?? new Date()
  if (input.channel !== 'portal') {
    const allowed = await mayActOnApplication(
      db,
      actor,
      'inspection.schedule',
      input.applicationId,
      signal,
    )
    if (!allowed) return err('forbidden')
  }
  const [app] = await db
    .select({
      id: applications.id,
      projectId: applications.projectId,
      stateCategory: applications.stateCategory,
    })
    .from(applications)
    .where(and(eq(applications.id, input.applicationId), applicationVisibleTo(actor)))
  if (app === undefined) return err('not_found')
  if (input.channel === 'portal') {
    const party = await isProjectParty(db, actor, app.projectId, [...PORTAL_PARTY_ROLES], signal)
    if (!party) return err('not_found')
  }
  const settings = await getInspectionSettings(db, signal)
  if (input.channel === 'portal' && !settings.portalRequestsEnabled) {
    return err('portal_requests_disabled')
  }
  if (await permitIsSuspended(db, app.id, app.stateCategory, signal)) {
    return err('permit_suspended')
  }
  if (!(await isIssuedApplication(db, app.id, app.stateCategory))) return err('not_issued')
  const types = await inspectableTypes(db, app.id, signal)
  const type = types.find((t) => t.checklistVersionId === input.checklistVersionId)
  if (type === undefined) return err('not_a_pinned_checklist')
  if (input.preferredDate !== undefined) {
    const today = await townToday(db, now, signal)
    const calendar = (await loadTownCalendar(db, signal)).current
    const open = schedulingDates(settings, calendar, today)
    if (!open.includes(input.preferredDate)) return err('preferred_date_unavailable')
  }
  return await transactionResult<{ inspectionId: string }, RequestInspectionError>(
    db,
    async (tx) => {
      await lockClosuresShared(tx)
      const [live] = await tx
        .select({ stateCategory: applications.stateCategory })
        .from(applications)
        .where(eq(applications.id, app.id))
        .for('update')
      if (live === undefined) return err('not_issued')
      if (await permitIsSuspended(tx, app.id, live.stateCategory, signal)) {
        return err('permit_suspended')
      }
      if (!(await isIssuedApplication(tx, app.id, live.stateCategory))) return err('not_issued')
      const blocked = await checkReinspection(tx, input, type.inspectionType)
      if (blocked !== null) return err(blocked)
      const [row] = await tx
        .insert(inspections)
        .values({
          applicationId: app.id,
          ...pinnedInspectionColumns(),
          bookingStatus: bookingFor('intake'),
          checklistVersionId: type.checklistVersionId,
          inspectionType: type.inspectionType,
          isFinal: type.final,
          channel: input.channel,
          requestedByUserId: actor.userId,
          preferredDate: input.preferredDate ?? null,
          contactName: input.contactName,
          contactPhone: input.contactPhone ?? null,
          accessNotes: input.accessNotes ?? null,
          reinspectionOf: input.reinspectionOf ?? null,
        })
        .returning({ id: inspections.id })
      const inspectionId = row?.id ?? ''
      await openInspectionCase(
        tx,
        actor,
        { inspectionId, applicationId: app.id, onDate: await townToday(tx, now, signal), now },
        signal,
      )
      const [site] = await tx
        .select({ parcelId: projects.parcelId })
        .from(applications)
        .innerJoin(projects, eq(projects.id, applications.projectId))
        .where(eq(applications.id, app.id))
      if (site !== undefined) {
        await linkRecordToParcel(
          tx,
          { recordKind: 'inspection', recordId: inspectionId, parcelId: site.parcelId },
          signal,
        )
      }
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: 'inspection.request',
          entityType: 'inspection',
          entityId: inspectionId,
          after: { applicationId: app.id, type: type.inspectionType, channel: input.channel },
        },
        signal,
      )
      return ok({ inspectionId })
    },
  )
}
