import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { portalStateLabel } from '@/features/portal/portalStateLabel'

export async function portalLabelOf(db: Db, applicationId: string): Promise<string> {
  const app = await loadApplicationContext(db, applicationId, new AbortController().signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no such application')
  return await portalStateLabel(db, app)
}
