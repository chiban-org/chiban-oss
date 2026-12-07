import type { Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CivilDate } from '@/types/civilDate'
import { err, type Result } from '@/types/result'

export type DisclosureError =
  | 'forbidden'
  | 'ground_required'
  | 'summary_missing'
  | 'review_incomplete'

export interface DisclosureInput {
  case: CaseRef
  disclosed: boolean
  ground: string
  decidedOn: CivilDate
}

export function recordDisclosure(
  _tx: Tx,
  _actor: Actor,
  _input: DisclosureInput,
  signal: AbortSignal,
  _now: Date,
): Promise<Result<void, DisclosureError>> {
  signal.throwIfAborted()
  return Promise.resolve(err('forbidden'))
}
