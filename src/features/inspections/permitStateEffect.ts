import { and, asc, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { type InspectionCancelReason, inspections } from '@/db/schema'
import type { SystemActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { queueCalendarPush } from '@/features/calendar/queuePush'
import { inspectionTypeLabel } from '@/features/inspections/siteInfo'
import { INSPECTION_PARTY_ROLES, queueForParties } from '@/features/notifications/queue'
import type { CivilDate } from '@/types/civilDate'

export type PermitStateReason = Extract<
  InspectionCancelReason,
  'permit_suspended' | 'permit_expired' | 'permit_closed'
>

const SYSTEM_JOB = 'inspections.permit_state'
const PERMIT_STATE: SystemActor = { kind: 'system', job: SYSTEM_JOB }

type OpenInspection = typeof inspections.$inferSelect

function notBefore(at: { effectiveOn: CivilDate; now: Date }): Date {
  const dayOfMove = new Date(`${at.effectiveOn}T12:00:00Z`)
  return dayOfMove > at.now ? dayOfMove : at.now
}

async function pushCancel(
  tx: Tx,
  inspection: OpenInspection,
  signal: AbortSignal,
): Promise<string | null> {
  const booked =
    inspection.bookingStatus === 'held' &&
    inspection.inspectorUserId !== null &&
    inspection.scheduledDate !== null &&
    inspection.startMinute !== null &&
    inspection.durationMinutes !== null
  if (!booked || inspection.inspectorUserId === null) return null
  return await queueCalendarPush(
    tx,
    {
      inspectionId: inspection.id,
      sequence: inspection.calendarSequence,
      op: 'cancel',
      inspectorUserId: inspection.inspectorUserId,
    },
    signal,
  )
}

export async function cancelOpenInspections(
  tx: Tx,
  applicationId: string,
  reason: PermitStateReason,
  signal: AbortSignal,
  at: { effectiveOn: CivilDate; now: Date },
): Promise<{ cancelled: number; pushIds: string[] }> {
  signal.throwIfAborted()
  const open = await tx
    .select()
    .from(inspections)
    .where(
      and(
        eq(inspections.applicationId, applicationId),
        inArray(inspections.bookingStatus, ['pending', 'held']),
      ),
    )
    .orderBy(asc(inspections.id))
    .for('update')
  const pushIds: string[] = []
  const { moveInspection } = await import('@/features/inspections/inspectionCase')
  for (const inspection of open) {
    const pushId = await pushCancel(tx, inspection, signal)
    if (pushId !== null) pushIds.push(pushId)
    const moved = await moveInspection(
      tx,
      PERMIT_STATE,
      {
        inspectionId: inspection.id,
        purpose: 'cancel_for_permit',
        outcome: reason,
        effectiveOn: at.effectiveOn,
        now: notBefore(at),
      },
      signal,
    )
    if (!moved.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'An open inspection did not cancel', {
        inspectionId: inspection.id,
        error: moved.error,
      })
    }
    await tx
      .update(inspections)
      .set({ cancelReason: reason })
      .where(eq(inspections.id, inspection.id))
    await queueForParties(
      tx,
      {
        event: 'inspection_cancelled',
        applicationId,
        discriminator: `${inspection.id}:cancelled`,
        extra: { inspectionLabel: inspectionTypeLabel(inspection.inspectionType) },
        roles: INSPECTION_PARTY_ROLES,
      },
      signal,
    )
    await writeAudit(
      tx,
      {
        actor: { kind: 'system', job: SYSTEM_JOB },
        action: 'inspection.cancel',
        entityType: 'inspection',
        entityId: inspection.id,
        before: { status: inspection.state },
        after: { status: moved.value.state, reason },
      },
      signal,
    )
  }
  return { cancelled: open.length, pushIds }
}
