import { and, eq, isNull } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { escrowAccounts, escrowEntries, townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { netAllocations } from '@/features/ledger/reversalAllocations'
import type { AllocationInput } from '@/features/ledger/types'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CivilDate } from '@/types/civilDate'
import { caseOf, type EscrowAccount, settleLowBalance } from './escrow'

export async function heldInEscrow(db: DbOrTx, ledgerEntryId: string): Promise<boolean> {
  return (await netAllocations(db, ledgerEntryId)).some(
    (n) => n.allocation.targetKind === 'escrow_deposit' && n.cents > 0,
  )
}

export async function lockDepositAccount(
  tx: Tx,
  ledgerEntryId: string,
): Promise<EscrowAccount | null> {
  const [deposit] = await tx
    .select({ accountId: escrowEntries.accountId })
    .from(escrowEntries)
    .where(and(eq(escrowEntries.ledgerEntryId, ledgerEntryId), eq(escrowEntries.kind, 'deposit')))
  if (deposit === undefined) return null
  await lockClosuresShared(tx)
  const [peek] = await tx
    .select()
    .from(escrowAccounts)
    .where(eq(escrowAccounts.id, deposit.accountId))
  if (peek === undefined) return null
  await lockCaseRow(tx, caseOf(peek))
  const [account] = await tx
    .select()
    .from(escrowAccounts)
    .where(eq(escrowAccounts.id, deposit.accountId))
    .for('update')
  return account ?? null
}

export function escrowReversedCents(allocations: readonly AllocationInput[]): number {
  return -allocations
    .filter((a) => a.targetKind === 'escrow_deposit')
    .reduce((sum, a) => sum + a.amountCents, 0)
}

async function lowerCloseOutRefund(
  tx: Tx,
  account: EscrowAccount,
  returned: { cents: number; on: CivilDate },
): Promise<void> {
  const [payable] = await tx
    .select()
    .from(townPayables)
    .where(
      and(
        eq(townPayables.kind, 'escrow_refund'),
        eq(townPayables.sourceKey, account.id),
        isNull(townPayables.closedOn),
      ),
    )
    .for('update')
  if (payable === undefined) return
  const principal = Math.max(payable.principalCents - returned.cents, 0)
  await tx
    .update(townPayables)
    .set({
      principalCents: principal,
      ledgerRefundableCents: Math.min(payable.ledgerRefundableCents, principal),
      closedOn: principal === 0 ? returned.on : null,
    })
    .where(eq(townPayables.id, payable.id))
}

export async function recordReturnedDeposit(
  tx: Tx,
  account: EscrowAccount,
  returned: { cents: number; on: CivilDate; ledgerEntryId: string; actor: Actor },
  signal: AbortSignal,
): Promise<void> {
  if (returned.cents <= 0) return
  await tx.insert(escrowEntries).values({
    accountId: account.id,
    kind: 'returned',
    cents: returned.cents,
    on: returned.on,
    ledgerEntryId: returned.ledgerEntryId,
    recordedBy: returned.actor.userId,
  })
  if (account.closedOn !== null) {
    await lowerCloseOutRefund(tx, account, { cents: returned.cents, on: returned.on })
    return
  }
  await settleLowBalance(
    tx,
    account,
    { on: returned.on, now: new Date(), actor: returned.actor },
    signal,
  )
}
