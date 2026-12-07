import { and, desc, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { ledgerAllocations, ledgerEntries, receipts } from '@/db/schema'
import { type ApplicationStage, isUnderReview } from '@/features/applications/applicationStage'
import type { ApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { previewFees } from '@/features/fees/preview'
import { ledgerEntryVisibleTo } from '@/features/ledger/visibility'

export interface PortalMoneyEntry {
  entryId: string
  entryType: string
  method: string
  checkNumber: string | null
  amountCents: number
  convenienceCents: number
  date: string
  receiptId: string | null
  receiptNumber: string | null
}

export type PortalFeeEstimate = { totalCents: number; due: 'at_intake' | 'at_approval' } | null

export async function moneyHistoryFor(
  db: Db,
  actor: Actor,
  applicationId: string,
): Promise<PortalMoneyEntry[]> {
  const rows = await db
    .select({
      entryId: ledgerEntries.id,
      entryType: ledgerEntries.entryType,
      method: ledgerEntries.method,
      checkNumber: ledgerEntries.checkNumber,
      amountCents: sql<number>`sum(${ledgerAllocations.amountCents})::int`,
      convenienceCents: sql<
        number | null
      >`(sum(${ledgerAllocations.amountCents}) filter (where ${ledgerAllocations.targetKind} = 'convenience_fee'))::int`,
      date: ledgerEntries.businessDate,
      postedAt: ledgerEntries.postedAt,
      receiptId: ledgerEntries.receiptId,
      receiptNumber: receipts.number,
    })
    .from(ledgerEntries)
    .innerJoin(ledgerAllocations, eq(ledgerAllocations.entryId, ledgerEntries.id))
    .leftJoin(receipts, eq(receipts.id, ledgerEntries.receiptId))
    .where(and(eq(ledgerAllocations.applicationId, applicationId), ledgerEntryVisibleTo(actor)))
    .groupBy(ledgerEntries.id, receipts.number)
    .orderBy(desc(ledgerEntries.postedAt), desc(ledgerEntries.id))
  return rows.map(({ postedAt: _postedAt, ...r }) => ({
    ...r,
    convenienceCents: r.convenienceCents ?? 0,
  }))
}

export async function feeEstimateFor(
  db: Db,
  app: ApplicationContext,
  stage: ApplicationStage,
  signal: AbortSignal,
): Promise<PortalFeeEstimate> {
  if (!stage.draft && !isUnderReview(stage)) return null
  const preview = await previewFees(db, app, signal)
  if (preview?.complete !== true || preview.totalCents === null || preview.totalCents <= 0) {
    return null
  }
  return { totalCents: preview.totalCents, due: app.typeBody.payTiming }
}
