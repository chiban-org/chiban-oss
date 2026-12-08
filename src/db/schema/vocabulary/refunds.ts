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
  uuid,
} from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { PAYABLE_KINDS } from '@/features/packs/schema/vocabulary/refunds'
import { ledgerEntries } from '../ledger'
import { caseTransitions } from '../lifecycle'
import { projectParties } from '../projects'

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
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('town_payables_case_idx').on(t.caseKind, t.caseId),
    check(
      'town_payables_amounts_check',
      sql`${t.principalCents} > 0 and ${t.ledgerRefundableCents} between 0 and ${t.principalCents}`,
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
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('town_payable_payouts_payable_idx').on(t.payableId),
    check('town_payable_payouts_cents_check', sql`${t.cents} > 0`),
  ],
)
