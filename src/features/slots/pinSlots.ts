import type { Tx } from '@/db/client'
import { getPublished, getPublishedAsOf, lockConfigKey } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import type { AuthoritySlotsBody } from './slotSettings'
import { pinTownBindings, townSlotsNamedBy } from './townBindings'

export async function pinSlotsAtFiling(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const slots = townSlotsNamedBy(lifecycle)
  if (slots.length === 0) return
  await lockConfigKey(tx, 'authority_slots', 'default')
  const inForce = await getPublishedAsOf(tx, 'authority_slots', 'default', on, signal)
  const published = inForce ?? (await getPublished(tx, 'authority_slots', 'default', signal))
  if (published === null) return
  const boundOn = inForce === null ? ((published.effectiveOn as CivilDate | null) ?? on) : on
  await pinTownBindings(tx, ref, {
    slots,
    body: published.body as AuthoritySlotsBody,
    on: boundOn,
  })
}
