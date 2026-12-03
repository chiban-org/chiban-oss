import { AppError, ErrorIds } from '@/constants/errorIds'
import { recordRestrictionAmendment } from '@/features/followUps/amendment'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import { filing, RECORD_NOW, RECORD_NOW_LATER } from '@/test/followUpFilingFixtures'
import { decidedApp, followUpContext } from '@/test/followUpFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

export const CERTIFICATE_A_FILED_ON = '2027-05-20'
export const AMENDED_ON = '2027-09-13'

export async function filedCertificate(): Promise<string> {
  const { db, world } = followUpContext()
  const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
  const filed = await recordFollowUpFiling(
    db,
    world.staff,
    await filing(id, 'restriction_certificate', CERTIFICATE_A_FILED_ON, 'Book 412 page 88'),
    signal,
    RECORD_NOW,
  )
  if (!filed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `filing failed: ${filed.error}`)
  return id
}

export async function amendedCertificate(): Promise<string> {
  const { db, world } = followUpContext()
  const id = await filedCertificate()
  const amended = await recordRestrictionAmendment(
    db,
    world.staff,
    { applicationId: id, amendedOn: d(AMENDED_ON), description: 'Fence condition removed.' },
    signal,
    RECORD_NOW_LATER,
  )
  if (!amended.ok) throw new AppError(ErrorIds.DB_INVARIANT, `amendment failed: ${amended.error}`)
  return id
}
