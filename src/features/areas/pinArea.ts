import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { ok, type Result } from '@/types/result'

export function pinAreaAtFiling(
  _tx: Tx,
  _ref: CaseRef,
  _on: CivilDate,
  _signal: AbortSignal,
): Promise<Result<void, 'not_allowed_in_area'>> {
  return Promise.resolve(ok(undefined))
}
