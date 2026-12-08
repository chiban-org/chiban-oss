import type { MovePurpose } from '@/features/lifecycle/purposes'
import { ok } from '@/types/result'
import { ownedByPurpose } from './ownedByPurpose'
import type { CaseKindHook } from './registry'

export const RECORDS_REQUEST_OWNERS = new Map<MovePurpose, string>([
  ['respond', 'Record the response from the request page.'],
  ['release', 'Record the release from the request page.'],
  ['deny', 'Record the denial from the request page.'],
  ['close', 'Close the request from the request page.'],
  ['withdraw', 'Record the withdrawal from the request page.'],
])

export const RECORDS_REQUEST_HOOK: CaseKindHook = {
  afterMove: () => Promise.resolve(ok(undefined)),
  ownedMoveCopy: ownedByPurpose(RECORDS_REQUEST_OWNERS),
}
