import type { Tx } from '@/db/client'
import type { CaseRow } from '@/features/lifecycle/store/caseRow'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { MoveInput } from './types'

export interface Scope {
  tx: Tx
  input: MoveInput
  signal: AbortSignal
  now: Date
  row: CaseRow
  lifecycle: Lifecycle
  transition: LifecycleTransition
}
