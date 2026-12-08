import { and, eq, isNull, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { caseHolds, documents, escrowAccounts, escrowEntries } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { releaseHold } from '@/features/lifecycle/holds/caseHolds'
import { placeHold } from '@/features/lifecycle/holds/holdPlacement'
import { caseDocumentRecord, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { EscrowKind } from '@/features/packs/schema/vocabulary/refunds'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type EscrowAccount = typeof escrowAccounts.$inferSelect
export type EscrowError = 'not_found' | 'closed'

export const MONEY_OUT_CAPABILITY = 'payment.refund_void_correct'

export async function mayPayOut(tx: Tx, actor: Actor, signal: AbortSignal): Promise<boolean> {
  return (await requireCapability(tx, actor.userId, MONEY_OUT_CAPABILITY, signal)).ok
}

export function findEscrowKind(
  kinds: readonly EscrowKind[] | undefined,
  key: string,
): EscrowKind | undefined {
  return (kinds ?? []).find((k) => k.key === key)
}

export function escrowKindIn(kinds: readonly EscrowKind[] | undefined, key: string) {
  const kind = findEscrowKind(kinds, key)
  if (kind === undefined) throw new AppError(ErrorIds.PACK_INVALID, `No escrow kind ${key}`)
  return kind
}

export function lowBalanceCents(kind: Pick<EscrowKind, 'lowBalanceBps'>, initialCents: number) {
  return Math.floor((initialCents * kind.lowBalanceBps + 5000) / 10000)
}

export function caseOf(account: EscrowAccount): CaseRef {
  return { kind: account.caseKind, id: account.caseId }
}

export async function lockAccount(
  tx: Tx,
  accountId: string,
): Promise<Result<EscrowAccount, EscrowError>> {
  await lockClosuresShared(tx)
  const [peek] = await tx.select().from(escrowAccounts).where(eq(escrowAccounts.id, accountId))
  if (peek === undefined) return err('not_found')
  await lockCaseRow(tx, caseOf(peek))
  const [account] = await tx
    .select()
    .from(escrowAccounts)
    .where(eq(escrowAccounts.id, accountId))
    .for('update')
  if (account === undefined) return err('not_found')
  return account.closedOn === null ? ok(account) : err('closed')
}

export async function escrowBalance(tx: Tx, accountId: string): Promise<number> {
  const [row] = await tx
    .select({
      cents: sql<number>`coalesce(sum(case when ${escrowEntries.kind} = 'deposit' then ${escrowEntries.cents}
        when ${escrowEntries.kind} in ('voucher', 'refund', 'returned') then -${escrowEntries.cents} else 0 end), 0)::int`,
    })
    .from(escrowEntries)
    .where(eq(escrowEntries.accountId, accountId))
  return row?.cents ?? 0
}

export async function activeHold(
  tx: Tx,
  account: EscrowAccount,
  holdKind: string,
): Promise<string | null> {
  const ref = caseOf(account)
  const [hold] = await tx
    .select({ id: caseHolds.id })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, ref.kind),
        eq(caseHolds.caseId, ref.id),
        eq(caseHolds.holdKind, holdKind),
        eq(caseHolds.sourceKind, 'escrow_account'),
        eq(caseHolds.sourceId, account.id),
        isNull(caseHolds.releasedOn),
      ),
    )
  return hold?.id ?? null
}

export async function settleLowBalance(
  tx: Tx,
  account: EscrowAccount,
  at: { on: CivilDate; now: Date; actor: AnyActor },
  signal: AbortSignal,
): Promise<void> {
  const kind = escrowKindIn(loadPack().escrowKinds, account.escrowKind)
  const ref = caseOf(account)
  const low = (await escrowBalance(tx, account.id)) < lowBalanceCents(kind, account.initialCents)
  const held = await activeHold(tx, account, kind.holdKind)
  if (low && held === null) {
    const placed = await placeHold(
      tx,
      {
        case: ref,
        holdKind: kind.holdKind,
        source: { kind: 'escrow_account', id: account.id },
        placedOn: at.on,
        byTransitionId: null,
        actor: at.actor,
      },
      signal,
    )
    if (!placed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `Escrow hold failed: ${placed.error}`)
  }
  if (!low && held !== null) {
    const released = await releaseHold(
      tx,
      { holdId: held, releasedOn: at.on, byTransitionId: null, source: `escrow:${account.id}` },
      at.actor,
      signal,
    )
    if (!released.ok)
      throw new AppError(ErrorIds.DB_INVARIANT, `Escrow release failed: ${released.error}`)
  }
  if (low === (held === null)) await refreshDisclosure(tx, ref, at.now, signal)
}

export interface DepositInput {
  accountId: string
  on: CivilDate
  cents: number
  method: 'cash' | 'check'
  checkNumber?: string
  payerName: string
}

export type DepositError =
  | EscrowError
  | 'forbidden'
  | 'over_allocated'
  | 'amount_mismatch'
  | 'check_number_required'
  | 'tendered_short'

export async function depositEscrow(
  tx: Tx,
  input: DepositInput,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<{ entryId: string }, DepositError>> {
  signal.throwIfAborted()
  const locked = await lockAccount(tx, input.accountId)
  if (!locked.ok) return locked
  const account = locked.value
  const now = new Date()
  const paid = await recordCounterPayment(
    tx,
    actor,
    {
      method: input.method,
      amountCents: input.cents,
      payerName: input.payerName,
      ...(input.checkNumber === undefined ? {} : { checkNumber: input.checkNumber }),
      allocations: [
        {
          targetKind: 'escrow_deposit',
          ...(account.caseKind === 'application' ? { applicationId: account.caseId } : {}),
          amountCents: input.cents,
        },
      ],
    },
    signal,
    now,
  )
  if (!paid.ok) return paid
  await tx.insert(escrowEntries).values({
    accountId: account.id,
    kind: 'deposit',
    cents: input.cents,
    on: input.on,
    ledgerEntryId: paid.value.entryId,
    recordedBy: actor.userId,
  })
  await settleLowBalance(tx, account, { on: input.on, now, actor }, signal)
  return ok({ entryId: paid.value.entryId })
}

export interface VoucherInput {
  accountId: string
  on: CivilDate
  cents: number
  professional: string
  documentId: string
}

async function documentOnCase(tx: Tx, ref: CaseRef, documentId: string): Promise<boolean> {
  const record = (await caseDocumentRecord(tx, ref)) ?? ref
  const [doc] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.recordKind, record.kind),
        eq(documents.recordId, record.id),
      ),
    )
  return doc !== undefined
}

export async function postVoucher(
  tx: Tx,
  voucher: VoucherInput,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<void, 'over_balance' | 'document_not_on_case' | 'forbidden' | EscrowError>> {
  signal.throwIfAborted()
  if (!(await mayPayOut(tx, actor, signal))) return err('forbidden')
  const locked = await lockAccount(tx, voucher.accountId)
  if (!locked.ok) return locked
  const account = locked.value
  if (!(await documentOnCase(tx, caseOf(account), voucher.documentId))) {
    return err('document_not_on_case')
  }
  if (voucher.cents > (await escrowBalance(tx, account.id))) return err('over_balance')
  await tx.insert(escrowEntries).values({
    accountId: account.id,
    kind: 'voucher',
    cents: voucher.cents,
    on: voucher.on,
    professional: voucher.professional,
    documentId: voucher.documentId,
    recordedBy: actor.userId,
  })
  await settleLowBalance(tx, account, { on: voucher.on, now: new Date(), actor }, signal)
  return ok(undefined)
}
