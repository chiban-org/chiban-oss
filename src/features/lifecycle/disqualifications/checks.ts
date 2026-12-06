import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { disqualifiedOn } from './store'

export async function isDisqualifiedOn(
  db: DbOrTx,
  ref: CaseRef,
  userId: string,
  on: CivilDate,
): Promise<boolean> {
  return (await disqualifiedOn(db, ref, on)).some((d) => d.userId === userId)
}

export async function disqualificationGround(
  db: DbOrTx,
  ref: CaseRef,
  userId: string,
  on: CivilDate,
): Promise<string | null> {
  return (await disqualifiedOn(db, ref, on)).find((d) => d.userId === userId)?.ground ?? null
}

export async function disqualifiedCountOn(
  db: DbOrTx,
  ref: CaseRef,
  on: CivilDate,
): Promise<number> {
  return new Set((await disqualifiedOn(db, ref, on)).map((d) => d.userId)).size
}
