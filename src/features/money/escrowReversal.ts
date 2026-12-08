import { and, eq, isNull, sql } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { escrowAccounts, escrowEntries, townPayablePayouts, townPayables } from '@/db/schema'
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

function centsOf(allocations: readonly AllocationInput[], kind: AllocationInput['targetKind']) {
  return -allocations
    .filter((a) => a.targetKind === kind)
    .reduce((sum, a) => sum + a.amountCents, 0)
}

export function escrowReversedCents(allocations: readonly AllocationInput[]): {
  held: number
  shortfall: number
} {
  return {
    held: centsOf(allocations, 'escrow_deposit'),
    shortfall: centsOf(allocations, 'escrow_shortfall'),
  }
}

export async function isEscrowDeposit(db: DbOrTx, ledgerEntryId: string): Promise<boolean> {
  const [deposit] = await db
    .select({ id: escrowEntries.id })
    .from(escrowEntries)
    .where(and(eq(escrowEntries.ledgerEntryId, ledgerEntryId), eq(escrowEntries.kind, 'deposit')))
  return deposit !== undefined
}

export async function withShortfall(
  db: DbOrTx,
  entry: { id: string; amountCents: number },
  held: { cents: number; allocations: AllocationInput[] },
): Promise<AllocationInput[]> {
  const shortfall = entry.amountCents - held.cents
  if (shortfall <= 0) return held.allocations
  const deposit = (await netAllocations(db, entry.id)).find(
    (n) => n.allocation.targetKind === 'escrow_deposit',
  )
  const applicationId = deposit?.allocation.applicationId
  return [
    ...held.allocations,
    {
      targetKind: 'escrow_shortfall',
      ...(applicationId === undefined ? {} : { applicationId }),
      amountCents: -shortfall,
    },
  ]
}

async function payoutsMade(tx: Tx, payableId: string): Promise<number> {
  const [row] = await tx
    .select({
      cents: sql<number>`coalesce(sum(${townPayablePayouts.cents}) filter (where ${townPayablePayouts.status} <> 'failed'), 0)::int`,
    })
    .from(townPayablePayouts)
    .where(eq(townPayablePayouts.payableId, payableId))
  return row?.cents ?? 0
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
  const settled = principal <= (await payoutsMade(tx, payable.id))
  await tx
    .update(townPayables)
    .set({
      principalCents: principal,
      ledgerRefundableCents: Math.min(payable.ledgerRefundableCents, principal),
      closedOn: settled ? returned.on : null,
    })
    .where(eq(townPayables.id, payable.id))
}

export async function recordReturnedDeposit(
  tx: Tx,
  account: EscrowAccount,
  returned: {
    reversed: { held: number; shortfall: number }
    on: CivilDate
    ledgerEntryId: string
    actor: Actor
  },
  signal: AbortSignal,
): Promise<void> {
  const { held, shortfall } = returned.reversed
  if (held + shortfall <= 0) return
  await tx.insert(escrowEntries).values({
    accountId: account.id,
    kind: 'returned',
    cents: held + shortfall,
    on: returned.on,
    ledgerEntryId: returned.ledgerEntryId,
    recordedBy: returned.actor.userId,
  })
  if (account.closedOn !== null) {
    await lowerCloseOutRefund(tx, account, { cents: held, on: returned.on })
    return
  }
  await settleLowBalance(
    tx,
    account,
    { on: returned.on, now: new Date(), actor: returned.actor },
    signal,
  )
}
