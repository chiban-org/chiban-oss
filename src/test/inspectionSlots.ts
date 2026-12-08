import { eq, TransactionRollbackError } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, inspections } from '@/db/schema'
import type { ConfigPins } from '@/features/config/bindings'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { pinnedAndLinked } from '@/test/inspectionFixtures'

const SLOT_DAY = '2027-08-02'
let nextStartMinute = 480

export async function bookScheduledSlot(
  db: Db,
  applicationId: string,
  inspectorUserId: string,
): Promise<string> {
  const [app] = await db.select().from(applications).where(eq(applications.id, applicationId))
  nextStartMinute += 1
  const [row] = await db
    .insert(inspections)
    .values({
      applicationId,
      checklistVersionId: (app?.configPins as ConfigPins).applicationType,
      inspectionType: 'framing',
      isFinal: false,
      channel: 'phone',
      contactName: 'Pat Contact',
      ...withStatus('inspection', 'scheduled'),
      bookingStatus: 'held',
      inspectorUserId,
      scheduledDate: SLOT_DAY,
      startMinute: nextStartMinute,
      durationMinutes: 60,
    })
    .returning({ id: inspections.id })
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'inspection not booked')
  return await pinnedAndLinked(db, row.id, applicationId)
}

export async function slotFreed(db: Db, inspectionId: string): Promise<boolean> {
  const [held] = await db.select().from(inspections).where(eq(inspections.id, inspectionId))
  if (held === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'inspection missing')
  const { id: _id, createdAt: _created, updatedAt: _updated, ...copy } = held
  try {
    await db.transaction(async (tx) => {
      await tx.insert(inspections).values({
        ...copy,
        ...withStatus('inspection', 'scheduled'),
        bookingStatus: 'held',
        cancelReason: null,
      })
      tx.rollback()
    })
  } catch (e) {
    if ((e as { cause?: { constraint?: string } }).cause?.constraint === 'inspections_slot_idx') {
      return false
    }
    if (e instanceof TransactionRollbackError) return true
    throw e
  }
  return true
}

export async function slotsOf(db: Db, applicationId: string) {
  const rows = await db
    .select()
    .from(inspections)
    .where(eq(inspections.applicationId, applicationId))
  return await Promise.all(
    rows.map(async (r) => ({ bookingStatus: r.bookingStatus, freed: await slotFreed(db, r.id) })),
  )
}
