import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'

async function lockedRow(tx: Tx, applicationId: string) {
  const [row] = await tx
    .select({ state: applications.state, stateCategory: applications.stateCategory })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
  return row ?? null
}

export async function lockApplication(
  tx: Tx,
  applicationId: string,
): Promise<ApplicationContext['state'] | null> {
  const row = await lockedRow(tx, applicationId)
  return row === null ? null : (row.state as ApplicationContext['state'])
}

export async function lockedAndFinished(tx: Tx, applicationId: string): Promise<boolean> {
  const row = await lockedRow(tx, applicationId)
  return row !== null && TERMINAL_CATEGORIES.some((category) => category === row.stateCategory)
}
