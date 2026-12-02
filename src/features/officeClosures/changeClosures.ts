import { and, eq, isNull } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { officeClosures } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenClocks } from '@/features/officeClosures/moveOpenClocks'
import { moveOpenSubjectDues } from '@/features/officeClosures/moveSubjectDues'
import { isOptionalHoliday } from '@/features/officeClosures/optionalHolidays'
import {
  ACTIVE_DAY_INDEX,
  ACTIVE_HOLIDAY_INDEX,
  isUniqueClash,
} from '@/features/officeClosures/uniqueClash'
import { activePack } from '@/features/packs/registry'
import { townToday } from '@/features/town/today'
import { type CivilDate, civilYear } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ClosureError =
  | 'forbidden'
  | 'reason_required'
  | 'already_closed'
  | 'not_found'
  | 'not_optional_holiday'
  | 'no_legal_holidays'
  | 'not_a_legal_holiday'

export interface ClosureMoves {
  movedClocks: number
  movedDeadlines: number
}

export const NO_MOVES: ClosureMoves = { movedClocks: 0, movedDeadlines: 0 }

export function insertedId(row: { id: string } | undefined, what: string): string {
  if (row === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `Inserting ${what} returned no row`)
  }
  return row.id
}

export async function activeRows(tx: Tx) {
  return await tx.select().from(officeClosures).where(isNull(officeClosures.removedOn))
}

export async function moveForNewClosure(
  tx: Tx,
  actor: Actor,
  before: TownCalendar,
  today: CivilDate,
  signal: AbortSignal,
  closedOn?: CivilDate,
): Promise<ClosureMoves> {
  const calendar = await loadTownCalendar(tx, signal)
  const clockIds = await moveOpenClocks(
    tx,
    actor,
    { before, after: calendar },
    today,
    signal,
    closedOn,
  )
  const movedDeadlines = await moveOpenSubjectDues(tx, actor, calendar, signal, closedOn)
  return { movedClocks: clockIds.length, movedDeadlines }
}

export function alreadyHoliday(
  closedOn: CivilDate,
  active: Awaited<ReturnType<typeof activeRows>>,
): boolean {
  const holidays = activePack().holidays(civilYear(closedOn))
  const observedKeys = new Set(
    active.flatMap((row) => (row.holidayKey === null ? [] : [row.holidayKey])),
  )
  const onHoliday = holidays.some(
    (holiday) =>
      holiday.date === closedOn &&
      (holiday.status !== 'office_may_close' || observedKeys.has(holiday.key)),
  )
  return (
    onHoliday ||
    active.some((row) => row.kind === 'town_legal_holiday' && row.closedOn === closedOn)
  )
}

export function alreadyClosed(
  closedOn: CivilDate,
  active: Awaited<ReturnType<typeof activeRows>>,
): boolean {
  return (
    alreadyHoliday(closedOn, active) ||
    active.some((row) => row.kind === 'one_off' && row.closedOn === closedOn)
  )
}

export async function addOneOffClosure(
  db: Db,
  actor: Actor,
  input: { closedOn: CivilDate; reason: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<ClosureMoves, ClosureError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  const reason = input.reason.trim()
  if (reason === '') return err('reason_required')
  try {
    return await insertOneOffClosure(db, actor, { closedOn: input.closedOn, reason }, signal, now)
  } catch (e) {
    if (isUniqueClash(e, ACTIVE_DAY_INDEX)) return err('already_closed')
    throw e
  }
}

async function insertOneOffClosure(
  db: Db,
  actor: Actor,
  input: { closedOn: CivilDate; reason: string },
  signal: AbortSignal,
  now: Date,
): Promise<Result<ClosureMoves, ClosureError>> {
  const { reason } = input
  return await transactionResult<ClosureMoves, ClosureError>(db, async (tx) => {
    await lockClosuresExclusive(tx)
    const today = await townToday(tx, now, signal)
    if (alreadyClosed(input.closedOn, await activeRows(tx))) return err('already_closed')
    const before = await loadTownCalendar(tx, signal)
    const [row] = await tx
      .insert(officeClosures)
      .values({
        kind: 'one_off',
        closedOn: input.closedOn,
        reason,
        addedOn: today,
        addedBy: actor.userId,
      })
      .returning({ id: officeClosures.id })
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'office_closure.added',
        entityType: 'office_closure',
        entityId: insertedId(row, 'an office closure'),
        after: { closedOn: input.closedOn, reason },
      },
      signal,
    )
    return ok(await moveForNewClosure(tx, actor, before, today, signal, input.closedOn))
  })
}

export async function removeOneOffClosure(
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
          eq(officeClosures.kind, 'one_off'),
          isNull(officeClosures.removedOn),
        ),
      )
      .returning({ id: officeClosures.id, closedOn: officeClosures.closedOn })
    if (removed === undefined) return err('not_found')
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'office_closure.removed',
        entityType: 'office_closure',
        entityId: removed.id,
        after: { closedOn: removed.closedOn, removedOn: today },
      },
      signal,
    )
    return ok(null)
  })
}

export async function setHolidayObserved(
  db: Db,
  actor: Actor,
  input: { holidayKey: string; observed: boolean },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<ClosureMoves, ClosureError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  try {
    return await applyHolidayObserved(db, actor, input, signal, now)
  } catch (e) {
    if (input.observed && isUniqueClash(e, ACTIVE_HOLIDAY_INDEX)) return ok(NO_MOVES)
    throw e
  }
}

async function applyHolidayObserved(
  db: Db,
  actor: Actor,
  input: { holidayKey: string; observed: boolean },
  signal: AbortSignal,
  now: Date,
): Promise<Result<ClosureMoves, ClosureError>> {
  return await transactionResult<ClosureMoves, ClosureError>(db, async (tx) => {
    await lockClosuresExclusive(tx)
    const today = await townToday(tx, now, signal)
    if (!isOptionalHoliday(input.holidayKey, today)) {
      return err('not_optional_holiday')
    }
    const [current] = await tx
      .select()
      .from(officeClosures)
      .where(
        and(
          eq(officeClosures.kind, 'observed_holiday'),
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
    if (!input.observed) {
      if (current === undefined) return ok(NO_MOVES)
      await tx
        .update(officeClosures)
        .set({ removedOn: today, removedBy: actor.userId })
        .where(eq(officeClosures.id, current.id))
      await audit('office_holiday.not_observed', current.id)
      return ok(NO_MOVES)
    }
    if (current !== undefined) return ok(NO_MOVES)
    const before = await loadTownCalendar(tx, signal)
    const [row] = await tx
      .insert(officeClosures)
      .values({
        kind: 'observed_holiday',
        holidayKey: input.holidayKey,
        addedOn: today,
        addedBy: actor.userId,
      })
      .returning({ id: officeClosures.id })
    await audit('office_holiday.observed', insertedId(row, 'an observed holiday'))
    return ok(await moveForNewClosure(tx, actor, before, today, signal))
  })
}
