import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

export const PROJECT_CASE_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: () => null,
}
