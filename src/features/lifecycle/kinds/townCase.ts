import { linkReachedCases } from '@/features/townCases/reachExisting'
import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

export const TOWN_CASE_HOOK: CaseKindHook = {
  beforeMove: linkReachedCases,
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: () => null,
}
