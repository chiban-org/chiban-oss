import { and, eq, ne } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { applications, inspections, users } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { isProjectParty } from '@/features/access/queries'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { mayActOnInspection, userMayActOnInspection } from '@/features/authz/classificationScope'
import { isOpenInspection, moveInspection } from '@/features/inspections/inspectionCase'
import { lockInspectionAfterApplication } from '@/features/inspections/lockInspection'
import { bookingRefusal } from '@/features/inspections/permitSuspension'
import { announceCancel, queueBookingNotices } from '@/features/inspections/scheduleNotices'
import {
  bookingConflict,
  loadRules,
  type Rules,
  type ScheduleError,
  type ScheduleInput,
  slotError,
} from '@/features/inspections/scheduleRules'
import { PORTAL_PARTY_ROLES } from '@/features/inspections/types'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export {
  MIN_OFF_GRID_REASON,
  type ScheduleError,
  type ScheduleInput,
} from '@/features/inspections/scheduleRules'

const UNIQUE_VIOLATION = '23505'

export interface ScheduleDeps {
  now?: Date
}

function isUniqueViolation(e: unknown): boolean {
  const cause = (e as { cause?: { code?: string } }).cause
  return cause?.code === UNIQUE_VIOLATION
}

interface SlotHold {
  input: ScheduleInput
  booking: { rules: Rules; now: Date }
  sequence: number
  offGridReason: string | null
}

async function holdSlot(
  tx: Tx,
  actor: Actor,
  hold: SlotHold,
  signal: AbortSignal,
): Promise<Result<void, ScheduleError>> {
  const { input, booking } = hold
  try {
    await tx
      .update(inspections)
      .set({
        inspectorUserId: input.inspectorUserId,
        scheduledDate: input.date,
        startMinute: input.startMinute,
        durationMinutes: booking.rules.settings.slotMinutes,
        calendarSequence: hold.sequence,
        offGridReason: hold.offGridReason,
      })
      .where(eq(inspections.id, input.inspectionId))
    const moved = await moveInspection(
      tx,
      actor,
      {
        inspectionId: input.inspectionId,
        purpose: 'book',
        effectiveOn: booking.rules.today,
        now: booking.now,
      },
      signal,
    )
    if (!moved.ok) return err(moved.error === 'not_moveable' ? 'not_schedulable' : moved.error)
    return ok(undefined)
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw new AppError(ErrorIds.INSP_SLOT_INVARIANT, 'slot index rejected a checked booking', {
        inspectionId: input.inspectionId,
      })
    }
    throw e
  }
}

async function bookInTransaction(
  tx: Tx,
  actor: Actor,
  input: ScheduleInput,
  booking: { rules: Rules; now: Date },
  signal: AbortSignal,
): Promise<Result<{ calendarSequence: number; pushIds: string[] }, ScheduleError>> {
  const { rules } = booking
  const found = await lockInspectionAfterApplication(tx, input.inspectionId)
  if (found === null) return err('not_found')
  const { inspection: locked, app } = found
  if (locked.rowVersion !== input.expectedRowVersion) return err('stale_version')
  if (!isOpenInspection(locked)) return err('not_schedulable')
  if (app === null) return err('not_schedulable')
  const refusal = await bookingRefusal(tx, locked.applicationId, app.stateCategory, signal)
  if (refusal !== null) return err(refusal)
  await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, input.inspectorUserId))
    .for('update')
  const booked = await tx
    .select({
      id: inspections.id,
      startMinute: inspections.startMinute,
      durationMinutes: inspections.durationMinutes,
    })
    .from(inspections)
    .where(
      and(
        eq(inspections.inspectorUserId, input.inspectorUserId),
        eq(inspections.scheduledDate, input.date),
        eq(inspections.bookingStatus, 'held'),
        ne(inspections.id, input.inspectionId),
      ),
    )
  const conflict = bookingConflict(booked, input, rules)
  if (conflict !== null) return err(conflict)
  const wasScheduled = locked.bookingStatus === 'held'
  const sequence = wasScheduled ? locked.calendarSequence + 1 : locked.calendarSequence
  const offGridReason = input.offGrid?.reason.trim() ?? null
  const onGrid = rules.openDates.has(input.date) && rules.grid.has(input.startMinute)
  const held = await holdSlot(
    tx,
    actor,
    { input, booking, sequence, offGridReason: onGrid ? null : offGridReason },
    signal,
  )
  if (!held.ok) return held
  const pushIds = await queueBookingNotices(
    tx,
    locked,
    { ...input, sequence, slotMinutes: rules.settings.slotMinutes },
    signal,
  )
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'inspection.schedule',
      entityType: 'inspection',
      entityId: input.inspectionId,
      before: wasScheduled
        ? {
            inspectorUserId: locked.inspectorUserId,
            date: locked.scheduledDate,
            start: locked.startMinute,
          }
        : null,
      after: {
        inspectorUserId: input.inspectorUserId,
        date: input.date,
        startMinute: input.startMinute,
        offGridReason: onGrid ? null : offGridReason,
      },
    },
    signal,
  )
  return ok({ calendarSequence: sequence, pushIds })
}

export async function scheduleInspection(
  db: Db,
  actor: Actor,
  input: ScheduleInput,
  signal: AbortSignal,
  deps: ScheduleDeps = {},
): Promise<Result<{ calendarSequence: number; pushIds: string[] }, ScheduleError>> {
  signal.throwIfAborted()
  if (!(await mayActOnInspection(db, actor, 'inspection.schedule', input.inspectionId, signal))) {
    return err('forbidden')
  }
  const [inspector] = await db
    .select({ isActive: users.isActive })
    .from(users)
    .where(eq(users.id, input.inspectorUserId))
  const qualifies =
    inspector?.isActive === true &&
    (await userMayActOnInspection(
      db,
      input.inspectorUserId,
      'inspection.record',
      input.inspectionId,
      signal,
    ))
  if (!qualifies) return err('not_an_inspector')
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    const now = deps.now ?? new Date()
    const rules = await loadRules(tx, now, signal)
    const invalid = slotError(input, rules)
    if (invalid !== null) return err(invalid)
    return await bookInTransaction(tx, actor, input, { rules, now }, signal)
  })
}

export interface CancelInput {
  inspectionId: string
  reason: 'requester' | 'staff'
  expectedRowVersion: number
}

export type CancelError = 'not_found' | 'forbidden' | 'stale_version' | 'not_cancellable'

async function stillAParty(
  tx: Tx,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const [app] = await tx
    .select({ projectId: applications.projectId })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return (
    app !== undefined &&
    (await isProjectParty(tx, actor, app.projectId, [...PORTAL_PARTY_ROLES], signal))
  )
}

export async function cancelInspection(
  db: Db,
  actor: Actor,
  input: CancelInput,
  signal: AbortSignal,
  deps: ScheduleDeps = {},
): Promise<Result<{ pushIds: string[] }, CancelError>> {
  signal.throwIfAborted()
  const isStaff = await mayActOnInspection(
    db,
    actor,
    'inspection.schedule',
    input.inspectionId,
    signal,
  )
  return await transactionResult(db, async (tx) => {
    const locked = (await lockInspectionAfterApplication(tx, input.inspectionId))?.inspection
    if (locked === undefined) return err('not_found')
    const ownRequest = locked.channel === 'portal' && locked.requestedByUserId === actor.userId
    if (!isStaff && !(ownRequest && (await stillAParty(tx, actor, locked.applicationId, signal)))) {
      return err('not_found')
    }
    if (locked.rowVersion !== input.expectedRowVersion) return err('stale_version')
    if (!isOpenInspection(locked)) return err('not_cancellable')
    const reason = isStaff ? input.reason : 'requester'
    const now = deps.now ?? new Date()
    const moved = await moveInspection(
      tx,
      actor,
      {
        inspectionId: locked.id,
        purpose: 'cancel',
        outcome: reason,
        effectiveOn: await townToday(tx, now, signal),
        now,
      },
      signal,
    )
    if (!moved.ok) return err(moved.error === 'not_moveable' ? 'not_cancellable' : moved.error)
    await tx.update(inspections).set({ cancelReason: reason }).where(eq(inspections.id, locked.id))
    const pushIds = await announceCancel(tx, actor, { locked, reason }, signal)
    return ok({ pushIds })
  })
}
