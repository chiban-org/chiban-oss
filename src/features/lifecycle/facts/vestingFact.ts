import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import {
  declaredVestingKinds,
  isActiveOn,
  type VestingSpan,
  vestingRecordsOf,
} from '@/features/vesting/active'
import type { CaseFactContext } from './caseFacts'

export type VestingFacts = readonly (VestingSpan & { vestingKind: string })[]

type VestingStatus = Extract<FactCondition, { fact: 'vesting' }>['status']

function statusOf(ctx: CaseFactContext, kind: string): VestingStatus {
  const on = ctx.moveOn ?? ctx.today
  const ofKind = (ctx.vesting ?? []).filter(
    (r) => r.vestingKind === kind && (on === null || r.fixedOn <= on),
  )
  if (ofKind.length === 0) return 'none'
  const active = ofKind.some((r) => (on === null ? r.endedOn === null : isActiveOn(r, on)))
  return active ? 'holds' : 'ended'
}

export function vestingHolds(
  ctx: CaseFactContext,
  when: Extract<FactCondition, { fact: 'vesting' }>,
): boolean {
  return statusOf(ctx, when.kind) === when.status
}

export async function vestingFactsOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<VestingFacts | undefined> {
  signal.throwIfAborted()
  if (declaredVestingKinds().length === 0) return undefined
  return (await vestingRecordsOf(db, ref)).map((r) => ({
    vestingKind: r.vestingKind,
    fixedOn: r.fixedOn,
    endedOn: r.endedOn,
    termEndsOn: r.termEndsOn,
  }))
}
