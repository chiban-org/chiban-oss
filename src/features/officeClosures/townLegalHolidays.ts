import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { officeClosures } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import {
  activeRows,
  alreadyHoliday,
  type ClosureError,
  type ClosureMoves,
  insertedId,
  moveForNewClosure,
  NO_MOVES,
} from '@/features/officeClosures/changeClosures'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import {
  ACTIVE_BOOKING_HOLIDAY_INDEX,
  ACTIVE_LEGAL_DAY_INDEX,
  isUniqueClash,
} from '@/features/officeClosures/uniqueClash'
import { activePack } from '@/features/packs/registry'
import { townToday } from '@/features/town/today'
import { type CivilDate, civilYear } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

function legalHolidaysAround(today: CivilDate) {
  const year = civilYear(today)
  return [...activePack().holidays(year), ...activePack().holidays(year + 1)].filter(
    (holiday) => holiday.status === 'legal_holiday',
  )
}

function packHasLegalHolidays(closedOn: CivilDate): boolean {
  return legalHolidaysAround(closedOn).length > 0
}

export async function addTownLegalHoliday(
  db: Db,
  actor: Actor,
  input: { closedOn: CivilDate; reason: string; closesBooking: boolean },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<ClosureMoves, ClosureError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  if (!packHasLegalHolidays(input.closedOn)) return err('no_legal_holidays')
  const reason = input.reason.trim()
  if (reason === '') return err('reason_required')
  try {
    return await insertTownLegalHoliday(db, actor, { ...input, reason }, signal, now)
  } catch (e) {
    if (isUniqueClash(e, ACTIVE_LEGAL_DAY_INDEX)) return err('already_closed')
    throw e
  }
}

async function insertTownLegalHoliday(
  db: Db,
  actor: Actor,
  input: { closedOn: CivilDate; reason: string; closesBooking: boolean },
  signal: AbortSignal,
  now: Date,
): Promise<Result<ClosureMoves, ClosureError>> {
  return await transactionResult<ClosureMoves, ClosureError>(db, async (tx) => {
    await lockClosuresExclusive(tx)
    const today = await townToday(tx, now, signal)
    if (alreadyHoliday(input.closedOn, await activeRows(tx))) return err('already_closed')
    const before = await loadTownCalendar(tx, signal)
    const [row] = await tx
      .insert(officeClosures)
      .values({
        kind: 'town_legal_holiday',
        closedOn: input.closedOn,
        reason: input.reason,
        closesBooking: input.closesBooking,
        addedOn: today,
        addedBy: actor.userId,
      })
      .returning({ id: officeClosures.id })
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'town_legal_holiday.added',
        entityType: 'office_closure',
        entityId: insertedId(row, 'a town legal holiday'),
        after: {
          closedOn: input.closedOn,
          reason: input.reason,
          closesBooking: input.closesBooking,
        },
      },
      signal,
    )
    return ok(await moveForNewClosure(tx, actor, before, today, signal, input.closedOn))
  })
}

export async function setHolidayBookingClosed(
  db: Db,
  actor: Actor,
  input: { holidayKey: string; closed: boolean },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<ClosureMoves, ClosureError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  try {
    return await applyBookingClosed(db, actor, input, signal, now)
  } catch (e) {
    if (input.closed && isUniqueClash(e, ACTIVE_BOOKING_HOLIDAY_INDEX)) return ok(NO_MOVES)
    throw e
  }
}

async function applyBookingClosed(
  db: Db,
  actor: Actor,
  input: { holidayKey: string; closed: boolean },
  signal: AbortSignal,
  now: Date,
): Promise<Result<ClosureMoves, ClosureError>> {
  return await transactionResult<ClosureMoves, ClosureError>(db, async (tx) => {
    await lockClosuresExclusive(tx)
    const today = await townToday(tx, now, signal)
    const legal = legalHolidaysAround(today)
    if (legal.length === 0) return err('no_legal_holidays')
    if (!legal.some((holiday) => holiday.key === input.holidayKey)) {
      return err('not_a_legal_holiday')
    }
    const [current] = await tx
      .select()
      .from(officeClosures)
      .where(
        and(
          eq(officeClosures.kind, 'booking_closed_holiday'),
          eq(officeClosures.holidayKey, input.holidayKey),
          isNull(officeClosures.removedOn),
        ),
      )
    const audit = (action: string, entityId: string) =>
      writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action,
          entityType: 'office_closure',
          entityId,
          after: { holidayKey: input.holidayKey },
        },
        signal,
      )
    if (!input.closed) {
      if (current === undefined) return ok(NO_MOVES)
      await tx
        .update(officeClosures)
        .set({ removedOn: today, removedBy: actor.userId })
        .where(eq(officeClosures.id, current.id))
      await audit('office_holiday.booking_opened', current.id)
      return ok(NO_MOVES)
    }
    if (current !== undefined) return ok(NO_MOVES)
    const [row] = await tx
      .insert(officeClosures)
      .values({
        kind: 'booking_closed_holiday',
        holidayKey: input.holidayKey,
        addedOn: today,
        addedBy: actor.userId,
      })
      .returning({ id: officeClosures.id })
    await audit('office_holiday.booking_closed', insertedId(row, 'a booking closure'))
    return ok(NO_MOVES)
  })
}

export async function removeTownLegalHoliday(
  db: Db,
  actor: Actor,
  input: { closureId: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<null, ClosureError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult<null, ClosureError>(db, async (tx) => {
    await lockClosuresExclusive(tx)
    const today = await townToday(tx, now, signal)
    const [removed] = await tx
      .update(officeClosures)
      .set({ removedOn: today, removedBy: actor.userId })
      .where(
        and(
          eq(officeClosures.id, input.closureId),
          eq(officeClosures.kind, 'town_legal_holiday'),
          isNull(officeClosures.removedOn),
        ),
      )
      .returning({ id: officeClosures.id, closedOn: officeClosures.closedOn })
    if (removed === undefined) return err('not_found')
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'town_legal_holiday.removed',
        entityType: 'office_closure',
        entityId: removed.id,
        after: { closedOn: removed.closedOn, removedOn: today },
      },
      signal,
    )
    return ok(null)
  })
}
