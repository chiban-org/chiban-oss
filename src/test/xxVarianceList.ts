import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { setApplicantParcels } from '@/features/abutters/applicantParcels'
import { issueList } from '@/features/abutters/issue'
import { generateList } from '@/features/abutters/lists'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { importScenario } from '@/test/abutterWorld'
import { type BoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { LIST_NOW, publishProjectionSettings } from '@/test/listFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export async function submitXxVariance(db: Db, world: BoardWorld): Promise<string> {
  const ids = await importScenario(db, world.staff)
  await publishProjectionSettings(db, world)
  const id = await submitBoardApplication(db, world, world.zbaTypeKey, '2027-03-02')
  const set = await setApplicantParcels(
    db,
    world.staff,
    { applicationId: id, parcelIds: [ids.A ?? ''] },
    signal,
  )
  if (!set.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'applicant parcels failed')
  await db
    .update(applications)
    .set({ values: { applicant_mailing_address: '12 Osprey Lane, Vellmora' } })
    .where(eq(applications.id, id))
  return id
}

export async function drawAndIssueList(db: Db, world: BoardWorld, applicationId: string) {
  const made = await generateList(db, world.staff, { applicationId }, signal, LIST_NOW)
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'generate failed')
  return await issueList(db, world.staff, { listId: made.value.listId }, signal, LIST_NOW)
}

export async function deriveHearingNotices(db: Db, applicationId: string) {
  const derived = await db.transaction((tx) =>
    deriveNoticeItems(
      tx,
      {
        subjectKind: 'hearing',
        subjectId: randomUUID(),
        applicationId,
        anchorDate: '2027-04-15' as CivilDate,
        stage: 'before_hearing',
      },
      signal,
    ),
  )
  if (!derived.ok) return derived
  return await db.query.noticeItems.findMany({
    where: (i, { eq: same }) => same(i.setId, derived.value.setId),
  })
}
