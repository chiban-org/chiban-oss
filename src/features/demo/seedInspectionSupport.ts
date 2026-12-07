import type { Db } from '@/db/client'
import { type InspectionDays, pickInspectionDays } from '@/features/demo/inspectionDays'
import type { actorFor } from '@/features/demo/seedPermitSupport'
import { attachDocument } from '@/features/documents/attach'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { getInspectionSettings } from '@/features/inspections/inspectionSettings'
import type { InspectionSettingsBody } from '@/features/inspections/settingsSchema'
import { packHolidayCalendar } from '@/features/packs/holidays'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type CivilDate, dayOfWeek } from '@/types/civilDate'

const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
)

function inspectionDayTest(settings: InspectionSettingsBody): (date: CivilDate) => boolean {
  const holidays = packHolidayCalendar()
  return (date) =>
    (settings.schedulingDays as number[]).includes(dayOfWeek(date)) && !holidays.isHoliday(date)
}

export async function seededInspectionDay(
  db: Db,
  today: CivilDate,
  signal: AbortSignal,
): Promise<CivilDate> {
  return (await inspectionDays(db, today, signal)).seeded
}

export async function aheadInspectionDay(
  db: Db,
  today: CivilDate,
  signal: AbortSignal,
): Promise<CivilDate> {
  return (await inspectionDays(db, today, signal)).ahead
}

export async function inspectionDays(
  db: Db,
  today: CivilDate,
  signal: AbortSignal,
): Promise<InspectionDays> {
  return pickInspectionDays(inspectionDayTest(await getInspectionSettings(db, signal)), today)
}

export async function attachPhoto(
  db: Db,
  objectStore: ObjectStore,
  inspector: Awaited<ReturnType<typeof actorFor>>,
  inspectionId: string,
  signal: AbortSignal,
): Promise<void> {
  const stored = await storeGeneratedBytes(db, objectStore, TINY_JPEG, 'image/jpeg', signal)
  await db.transaction((tx) =>
    attachDocument(
      tx,
      inspector,
      {
        target: { kind: 'inspection', id: inspectionId },
        title: 'Stair opening without blocking',
        docKind: 'inspection_photo',
        audiences: ['project_parties'],
        isPublic: false,
        file: { sha256: stored.sha256, filename: 'stair-opening.jpg', contentType: 'image/jpeg' },
      },
      signal,
    ),
  )
}
