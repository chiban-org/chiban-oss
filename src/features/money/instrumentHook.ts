import type { CaseKindHook } from '@/features/lifecycle/kinds/registry'
import { ok } from '@/types/result'

export const INSTRUMENT_HOOK: CaseKindHook = {
  recorderCapability: () => 'enforcement.manage',
  afterMove() {
    return Promise.resolve(ok(undefined))
  },
}
