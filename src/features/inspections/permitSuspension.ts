import type { DbOrTx } from '@/db/client'
import { permitAppealOpen } from '@/features/appeals/permitAppeals'
import { holdSuspends } from '@/features/enforcement/holdReads'
import {
  isIssuedApplication,
  isSuspendedApplication,
} from '@/features/lifecycle/applicationStanding'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export async function appealOrHoldStops(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  signal.throwIfAborted()
  return (
    (await permitAppealOpen(db, applicationId)) || (await holdSuspends(db, applicationId, signal))
  )
}

export async function permitIsSuspended(
  db: DbOrTx,
  applicationId: string,
  category: StateCategory,
  signal: AbortSignal,
): Promise<boolean> {
  return (
    (await isSuspendedApplication(db, applicationId, category)) ||
    (await appealOrHoldStops(db, applicationId, signal))
  )
}

export async function bookingRefusal(
  db: DbOrTx,
  applicationId: string,
  category: StateCategory,
  signal: AbortSignal,
): Promise<'permit_suspended' | 'not_schedulable' | null> {
  if (await permitIsSuspended(db, applicationId, category, signal)) return 'permit_suspended'
  return (await isIssuedApplication(db, applicationId, category)) ? null : 'not_schedulable'
}
