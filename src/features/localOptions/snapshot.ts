import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { defaultOptionValues } from '@/features/localOptions/evaluate'
import { getLocalOptions } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import type { LocalOptionValues } from '@/features/packs/schema'

export async function captureLocalOptions(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<void> {
  const { values } = await getLocalOptions(tx, signal)
  await tx
    .update(applications)
    .set({ applicability: values })
    .where(eq(applications.id, applicationId))
}

export function optionSnapshotOf(
  app: Pick<ApplicationContext, 'applicability'>,
): LocalOptionValues {
  return { ...defaultOptionValues(loadPack().localOptions), ...(app.applicability ?? {}) }
}
