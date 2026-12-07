import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

export const APPEAL_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: () => null,
}
