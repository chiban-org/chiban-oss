import { and, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { inspections, userRoles, users } from '@/db/schema'
import { plumbingInspectorOwns } from '@/features/authz/classificationScope'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { getInspectionSettings } from '@/features/inspections/inspectionSettings'
import { schedulingDates, slotStarts } from '@/features/inspections/slots'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import type { CivilDate } from '@/types/civilDate'

const INSPECTOR_ROLES = ['inspector', 'plumbing_inspector']

export interface DayAvailability {
  date: CivilDate
  inspectorUserId: string
  freeStarts: number[]
  booked: number
}

export async function listInspectors(
  db: DbOrTx,
  signal: AbortSignal,
): Promise<{ userId: string; name: string }[]> {
  signal.throwIfAborted()
  return await db
    .selectDistinct({ userId: users.id, name: users.displayName })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(and(inArray(userRoles.role, INSPECTOR_ROLES), eq(users.isActive, true)))
    .orderBy(users.displayName)
}

export async function listInspectorsFor(
  db: DbOrTx,
  classification: string | undefined,
  signal: AbortSignal,
): Promise<{ userId: string; name: string }[]> {
  signal.throwIfAborted()
  const role = plumbingInspectorOwns(classification) ? 'plumbing_inspector' : 'inspector'
  return await db
    .selectDistinct({ userId: users.id, name: users.displayName })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(and(eq(userRoles.role, role), eq(users.isActive, true)))
    .orderBy(users.displayName)
}

export async function availability(
  db: DbOrTx,
  range: { inspectorUserId?: string; from: CivilDate; to: CivilDate },
  today: CivilDate,
  signal: AbortSignal,
  townCalendar?: TownCalendar,
): Promise<DayAvailability[]> {
  signal.throwIfAborted()
  const settings = await getInspectionSettings(db, signal)
  const calendar = (townCalendar ?? (await loadTownCalendar(db, signal))).current
  const dates = schedulingDates(settings, calendar, today).filter(
    (d) => d >= range.from && d <= range.to,
  )
  const inspectors =
    range.inspectorUserId === undefined
      ? (await listInspectors(db, signal)).map((i) => i.userId)
      : [range.inspectorUserId]
  if (dates.length === 0 || inspectors.length === 0) return []
  const booked = await db
    .select({
      inspectorUserId: inspections.inspectorUserId,
      date: inspections.scheduledDate,
      start: inspections.startMinute,
      length: inspections.durationMinutes,
    })
    .from(inspections)
    .where(
      and(
        eq(inspections.status, 'scheduled'),
        inArray(inspections.inspectorUserId, inspectors),
        inArray(inspections.scheduledDate, dates),
      ),
    )
  const starts = slotStarts(settings)
  return dates.flatMap((date) =>
    inspectors.map((inspectorUserId) => {
      const taken = booked.filter((b) => b.inspectorUserId === inspectorUserId && b.date === date)
      const isFree = (s: number) =>
        !taken.some(
          (t) =>
            t.start !== null &&
            t.length !== null &&
            s < t.start + t.length &&
            t.start < s + settings.slotMinutes,
        )
      return {
        date,
        inspectorUserId,
        freeStarts: starts.filter(isFree),
        booked: taken.length,
      }
    }),
  )
}
