import type { DbOrTx } from '@/db/client'
import { resolveSettingChoice, type SettingChoice } from '@/features/config/resolveSetting'
import { getVersion } from '@/features/config/store'
import type { CivilDate } from '@/types/civilDate'

export async function feeScheduleChoice(
  db: DbOrTx,
  applicationId: string,
  pinnedScheduleId: string,
  on: CivilDate,
  signal: AbortSignal,
): Promise<SettingChoice | null> {
  const pinned = await getVersion(db, pinnedScheduleId, signal)
  if (pinned === null) return null
  const ref = { kind: 'application' as const, id: applicationId }
  return await resolveSettingChoice(db, ref, 'fee_schedule', pinned.key, on, signal)
}
