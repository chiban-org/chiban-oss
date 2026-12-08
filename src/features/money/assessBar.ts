import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ok, type Result } from '@/types/result'

export function assessmentBar(
  _tx: Tx,
  _ref: CaseRef,
  _stage: string,
  _signal: AbortSignal,
): Promise<Result<void, 'fees_barred'>> {
  return Promise.resolve(ok(undefined))
}
