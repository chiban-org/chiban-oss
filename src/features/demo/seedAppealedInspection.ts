import type { Db } from '@/db/client'
import { inspections } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { bookingFor } from '@/features/inspections/booking'
import { checklistItems } from '@/features/inspections/checklistItems'
import { cancelOpenInspections } from '@/features/inspections/permitStateEffect'
import { legacyCategoryOf, withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import type { CivilDate } from '@/types/civilDate'

export async function seedAppealedInspection(
  db: Db,
  appealed: string,
  booking: { staff: Actor; inspector: Actor; day: CivilDate; slot: number },
  signal: AbortSignal,
): Promise<void> {
  const footing = await checklistItems(db, appealed, 'footing', signal)
  await db.transaction(async (tx) => {
    await tx.insert(inspections).values({
      applicationId: appealed,
      checklistVersionId: footing.checklistVersionId,
      inspectionType: 'footing',
      isFinal: false,
      channel: 'phone',
      requestedByUserId: booking.staff.userId,
      contactName: 'Pat Contractor',
      contactPhone: '603-555-0142',
      ...withStatus('inspection', 'scheduled'),
      bookingStatus: bookingFor(legacyCategoryOf('inspection', 'scheduled')),
      inspectorUserId: booking.inspector.userId,
      scheduledDate: booking.day,
      startMinute: booking.slot,
      durationMinutes: 60,
    })
    await cancelOpenInspections(tx, appealed, 'permit_suspended', signal)
  })
}
