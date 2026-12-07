import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

export const RECORDS_REQUEST_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
}
