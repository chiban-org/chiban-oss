import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { escrowAccounts, escrowEntries } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { Actor } from '@/features/auth/actor'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import { type HoldEffectError, releaseHold } from '@/features/lifecycle/holds/caseHolds'
import { loadPack } from '@/features/packs/loadPack'
import type { EscrowKind } from '@/features/packs/schema/vocabulary/refunds'
import { type CivilDate, daysBetween } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import {
  activeHold,
  caseOf,
  type EscrowAccount,
  type EscrowError,
  escrowBalance,
  escrowKindIn,
  lockAccount,
  mayPayOut,
} from './escrow'
import { insertPayable } from './payables'

const DAYS_PER_YEAR = 365n
const WHOLE = 10_000n

export function escrowInterestCents(
  kind: Pick<EscrowKind, 'interest'>,
  balance: number,
  days: number,
): number {
  const interest = kind.interest
  if (interest === undefined || balance < interest.minBalanceCents || days <= 0) return 0
  const scaled = BigInt(balance) * BigInt(interest.bpsPerYear) * BigInt(days)
  const divisor = DAYS_PER_YEAR * WHOLE
  return Number((scaled + divisor / 2n) / divisor)
}

export interface CloseInput {
  accountId: string
  on: CivilDate
  byTransitionId?: string | null
}

async function owe(
  tx: Tx,
  account: EscrowAccount,
  entry: {
    kind: 'refund' | 'interest'
    cents: number
    on: CivilDate
    byTransitionId: string | null
  },
): Promise<void> {
  if (entry.cents <= 0) return
  await tx.insert(escrowEntries).values({
    accountId: account.id,
    kind: entry.kind,
    cents: entry.cents,
    on: entry.on,
  })
  await insertPayable(tx, {
    case: caseOf(account),
    kind: entry.kind === 'refund' ? 'escrow_refund' : 'interest',
    sourceKey: account.id,
    principalCents: entry.cents,
    ledgerRefundableCents: entry.kind === 'refund' ? entry.cents : 0,
    byTransitionId: entry.byTransitionId,
  })
}

export async function closeLockedEscrow(
  tx: Tx,
  account: EscrowAccount,
  input: CloseInput,
  run: { actor: AnyActor; signal: AbortSignal },
): Promise<Result<void, HoldEffectError>> {
  const kind = escrowKindIn(loadPack().escrowKinds, account.escrowKind)
  const balance = await escrowBalance(tx, account.id)
  const byTransitionId = input.byTransitionId ?? null
  const days = daysBetween(account.openedOn as CivilDate, input.on)
  await owe(tx, account, { kind: 'refund', cents: balance, on: input.on, byTransitionId })
  const interest = escrowInterestCents(kind, balance, days)
  await owe(tx, account, { kind: 'interest', cents: interest, on: input.on, byTransitionId })
  await tx
    .update(escrowAccounts)
    .set({ closedOn: input.on })
    .where(eq(escrowAccounts.id, account.id))
  const held = await activeHold(tx, account, kind.holdKind)
  if (held === null) return ok(undefined)
  const released = await releaseHold(
    tx,
    { holdId: held, releasedOn: input.on, byTransitionId, source: `escrow:${account.id}` },
    run.actor,
    run.signal,
  )
  if (!released.ok && released.error !== 'not_active') return err(released.error)
  await refreshDisclosure(tx, caseOf(account), new Date(), run.signal)
  return ok(undefined)
}

export async function closeEscrow(
  tx: Tx,
  input: CloseInput,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<void, EscrowError | HoldEffectError | 'forbidden'>> {
  signal.throwIfAborted()
  if (!(await mayPayOut(tx, actor, signal))) return err('forbidden')
  const locked = await lockAccount(tx, input.accountId)
  if (!locked.ok) return locked
  return await closeLockedEscrow(tx, locked.value, input, { actor, signal })
}
