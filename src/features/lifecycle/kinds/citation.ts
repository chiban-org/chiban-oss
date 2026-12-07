import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

export const CITATION_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
}
