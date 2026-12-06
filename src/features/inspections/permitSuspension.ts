import type { DbOrTx } from '@/db/client'
import { isSuspended } from '@/features/appeals/suspension'
import {
  isIssuedApplication,
  isSuspendedApplication,
} from '@/features/lifecycle/applicationStanding'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export async function permitIsSuspended(
  db: DbOrTx,
  applicationId: string,
  category: StateCategory,
  signal: AbortSignal,
): Promise<boolean> {
  return (
    (await isSuspendedApplication(db, applicationId, category)) ||
    (await isSuspended(db, applicationId, signal))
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
