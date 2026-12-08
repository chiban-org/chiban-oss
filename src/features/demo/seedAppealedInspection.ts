import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { inspections } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { bookingFor } from '@/features/inspections/booking'
import { checklistItems } from '@/features/inspections/checklistItems'
import { linkInspection } from '@/features/inspections/inspectionCase'
import { inspectionLifecycleOf, inspectionPin } from '@/features/inspections/inspectionLifecycle'
import { cancelOpenInspections } from '@/features/inspections/permitStateEffect'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'

function bookedState(): { state: string; stateCategory: StateCategory } {
  const lifecycle = inspectionLifecycleOf()
  const key = lifecycle.transitions.find((t) => t.purpose === 'book')?.to
  const state = lifecycle.states.find((s) => s.key === key)
  if (state === undefined) throw new AppError(ErrorIds.PACK_INVALID, 'No inspection booking state')
  return { state: state.key, stateCategory: state.category }
}

export async function seedAppealedInspection(
  db: Db,
  appealed: string,
  booking: { staff: Actor; inspector: Actor; day: CivilDate; slot: number; now: Date },
  signal: AbortSignal,
): Promise<void> {
  const footing = await checklistItems(db, appealed, 'footing', signal)
  const booked = bookedState()
  await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    const [row] = await tx
      .insert(inspections)
      .values({
        applicationId: appealed,
        checklistVersionId: footing.checklistVersionId,
        inspectionType: 'footing',
        isFinal: false,
        channel: 'phone',
        requestedByUserId: booking.staff.userId,
        contactName: 'Pat Contractor',
        contactPhone: '603-555-0142',
        ...booked,
        ...inspectionPin(),
        bookingStatus: bookingFor(booked.stateCategory),
        inspectorUserId: booking.inspector.userId,
        scheduledDate: booking.day,
        startMinute: booking.slot,
        durationMinutes: 60,
      })
      .returning({ id: inspections.id })
    await linkInspection(tx, row?.id ?? '', appealed, booking.day)
    await cancelOpenInspections(tx, appealed, 'permit_suspended', signal, {
      effectiveOn: booking.day,
      now: booking.now,
    })
  })
}
