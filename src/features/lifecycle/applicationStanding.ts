import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { enteredBy, isSuspendedCase } from '@/features/lifecycle/entered'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface LockedApplicationState {
  state: string
  stateCategory: StateCategory
  terminal: boolean
}

export async function lockApplicationState(
  tx: Tx,
  applicationId: string,
): Promise<LockedApplicationState | null> {
  const [row] = await tx
    .select({ state: applications.state, stateCategory: applications.stateCategory })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
  if (row === undefined) return null
  return { ...row, terminal: isTerminalCategory(row.stateCategory) }
}

export async function isSuspendedApplication(
  db: DbOrTx,
  applicationId: string,
  category: StateCategory,
): Promise<boolean> {
  return (
    category === 'active' && (await isSuspendedCase(db, { kind: 'application', id: applicationId }))
  )
}

export async function isIssuedApplication(
  db: DbOrTx,
  applicationId: string,
  category: StateCategory,
): Promise<boolean> {
  return category === 'active' && !(await isSuspendedApplication(db, applicationId, category))
}

export function isFiledIntake(app: { stateKey: string; stateCategory: StateCategory }): boolean {
  return app.stateCategory === 'intake' && app.stateKey !== PRE_FILING_STATE
}

export async function isWithdrawnApplication(
  db: DbOrTx,
  applicationId: string,
  category: StateCategory,
): Promise<boolean> {
  if (category !== 'closed_other') return false
  const entered = await enteredBy(db, { kind: 'application', id: applicationId })
  return entered?.purpose === 'withdraw'
}
