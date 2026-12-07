import type { Tx } from '@/db/client'
import type { EffectContext, EffectError } from '@/features/lifecycle/effects/types'
import { err, type Result } from '@/types/result'

export function holdsOnMembers(
  _tx: Tx,
  _ctx: EffectContext,
  _input: { holdKind: string; place: boolean },
  _signal: AbortSignal,
): Promise<Result<void, EffectError>> {
  return Promise.resolve(err('no_members'))
}
