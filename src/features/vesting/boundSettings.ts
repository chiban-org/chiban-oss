import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { boundSettingKeys } from '@/features/clocks/scopedKeys'
import { type ConfigPins, effectiveBindings } from '@/features/config/bindings'
import { getVersion } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'

export async function boundClockSettingKeys(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<string[]> {
  if (ref.kind !== 'application') return []
  const [row] = await db
    .select({ pins: applications.configPins })
    .from(applications)
    .where(eq(applications.id, ref.id))
  if (row === undefined) return []
  const type = await getVersion(db, (row.pins as ConfigPins).applicationType, signal)
  if (type === null) return []
  const pack = loadPack()
  return boundSettingKeys(pack, effectiveBindings(type.body as ApplicationTypeBody, pack))
}
