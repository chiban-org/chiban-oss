import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { PAYABLE_KINDS } from '@/features/packs/schema/vocabulary/refunds'
import { documents } from '../documents'
import { ledgerEntries } from '../ledger'
import { caseTransitions } from '../lifecycle'
import { projectParties } from '../projects'

export interface LineCut {
  stage: string
  feeCode: string
  cents: number
}

export const townPayables = pgTable(
  'town_payables',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    kind: text('kind', { enum: PAYABLE_KINDS }).notNull(),
    sourceKey: text('source_key').notNull(),
    principalCents: integer('principal_cents').notNull(),
    ledgerRefundableCents: integer('ledger_refundable_cents').notNull(),
    accrual: jsonb('accrual'),
    accruesFrom: date('accrues_from', { mode: 'string' }),
    createdByTransitionId: uuid('created_by_transition_id').references(() => caseTransitions.id),
    closedOn: date('closed_on', { mode: 'string' }),
    lineCuts: jsonb('line_cuts').$type<LineCut[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('town_payables_case_idx').on(t.caseKind, t.caseId),
    check(
      'town_payables_amounts_check',
      sql`${t.principalCents} >= 0 and ${t.ledgerRefundableCents} between 0 and ${t.principalCents}`,
    ),
    check('town_payables_accrual_check', sql`(${t.accrual} is null) = (${t.accruesFrom} is null)`),
  ],
)

export const refundSettlements = pgTable(
  'refund_settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    refundKey: text('refund_key').notNull(),
    settledOn: date('settled_on', { mode: 'string' }).notNull(),
    reducedCents: integer('reduced_cents').notNull(),
    payableCents: integer('payable_cents').notNull(),
    payableId: uuid('payable_id').references(() => townPayables.id),
    lineCuts: jsonb('line_cuts').$type<LineCut[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('refund_settlements_case_idx').on(t.caseKind, t.caseId, t.refundKey),
    check(
      'refund_settlements_amounts_check',
      sql`${t.reducedCents} >= 0 and ${t.payableCents} >= 0 and ${t.reducedCents} + ${t.payableCents} > 0`,
    ),
    check(
      'refund_settlements_payable_check',
      sql`(${t.payableId} is null) = (${t.payableCents} = 0)`,
    ),
  ],
)

export const PAYOUT_STATUSES = ['paid', 'pending', 'failed'] as const

export const townPayablePayouts = pgTable(
  'town_payable_payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    payableId: uuid('payable_id')
      .notNull()
      .references(() => townPayables.id),
    paidOn: date('paid_on', { mode: 'string' }).notNull(),
    cents: integer('cents').notNull(),
    payeePartyId: uuid('payee_party_id').references(() => projectParties.id),
    payeeName: text('payee_name').notNull(),
    method: text('method').notNull(),
    reference: text('reference').notNull(),
    ledgerEntryId: uuid('ledger_entry_id').references(() => ledgerEntries.id),
    status: text('status', { enum: PAYOUT_STATUSES }).notNull().default('paid'),
    refundObjectId: text('refund_object_id'),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('town_payable_payouts_payable_idx').on(t.payableId),
    uniqueIndex('town_payable_payouts_refund_object_uq').on(t.refundObjectId),
    check('town_payable_payouts_cents_check', sql`${t.cents} > 0`),
    check(
      'town_payable_payouts_status_check',
      sql`${t.status} in ('paid', 'pending', 'failed')
        and (${t.status} = 'paid' or ${t.refundObjectId} is not null)`,
    ),
  ],
)

export const ESCROW_ENTRY_KINDS = ['deposit', 'voucher', 'refund', 'interest', 'returned'] as const

export const escrowAccounts = pgTable(
  'escrow_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    escrowKind: text('escrow_kind').notNull(),
    initialCents: integer('initial_cents').notNull(),
    openedOn: date('opened_on', { mode: 'string' }).notNull(),
    closedOn: date('closed_on', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('escrow_accounts_case_idx').on(t.caseKind, t.caseId),
    uniqueIndex('escrow_accounts_open_kind_uq')
      .on(t.caseKind, t.caseId, t.escrowKind)
      .where(sql`${t.closedOn} is null`),
    check('escrow_accounts_initial_check', sql`${t.initialCents} > 0`),
  ],
)

export const escrowEntries = pgTable(
  'escrow_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => escrowAccounts.id),
    kind: text('kind', { enum: ESCROW_ENTRY_KINDS }).notNull(),
    cents: integer('cents').notNull(),
    on: date('on', { mode: 'string' }).notNull(),
    ledgerEntryId: uuid('ledger_entry_id').references(() => ledgerEntries.id),
    professional: text('professional'),
    documentId: uuid('document_id').references(() => documents.id),
    recordedBy: uuid('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('escrow_entries_account_idx').on(t.accountId),
    check('escrow_entries_cents_check', sql`${t.cents} > 0`),
    check(
      'escrow_entries_voucher_check',
      sql`(${t.kind} = 'voucher') = (${t.professional} is not null and ${t.documentId} is not null)`,
    ),
  ],
)
