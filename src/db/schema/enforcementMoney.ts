import { sql } from 'drizzle-orm'
import { check, date, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { citations } from './citations'
import { documents } from './documents'
import { enforcementCases } from './enforcement'
import { orderCourtSteps } from './enforcementCourt'
import { enforcementOrders } from './enforcementOrders'
import { caseTransitions } from './lifecycle'

export const FINE_KINDS = ['civil_penalty', 'costs_and_fees', 'restitution'] as const
export const COUNSEL_PURPOSES = [
  'motion_to_enforce',
  'injunction',
  'penalty_action',
  'other',
] as const
export const COUNSEL_OUTCOME_KINDS = [
  'motion_filed',
  'hearing_held',
  'judgment_for_town',
  'judgment_for_respondent',
  'settled',
  'dismissed',
  'withdrawn',
  'appealed_to_superior_court',
] as const

export const counselReferrals = pgTable(
  'counsel_referrals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => enforcementCases.id),
    referredOn: date('referred_on', { mode: 'string' }).notNull(),
    counselName: text('counsel_name').notNull(),
    purpose: text('purpose', { enum: COUNSEL_PURPOSES }).notNull(),
    packetDocumentId: uuid('packet_document_id')
      .notNull()
      .references(() => documents.id),
    referredBy: uuid('referred_by').notNull(),
  },
  (t) => [index('counsel_referrals_case_idx').on(t.caseId)],
)

export const counselOutcomes = pgTable(
  'counsel_outcomes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    referralId: uuid('referral_id')
      .notNull()
      .references(() => counselReferrals.id),
    kind: text('kind', { enum: COUNSEL_OUTCOME_KINDS }).notNull(),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    court: text('court'),
    docket: text('docket'),
    documentId: uuid('document_id').references(() => documents.id),
    note: text('note'),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('counsel_outcomes_referral_idx').on(t.referralId)],
)

export const enforcementFines = pgTable(
  'enforcement_fines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => enforcementCases.id),
    orderId: uuid('order_id').references(() => enforcementOrders.id),
    kind: text('kind', { enum: FINE_KINDS }).notNull(),
    ruleKey: text('rule_key'),
    amountCents: integer('amount_cents').notNull(),
    perDayCents: integer('per_day_cents'),
    accruesFrom: date('accrues_from', { mode: 'string' }),
    accruesUntil: date('accrues_until', { mode: 'string' }),
    capCents: integer('cap_cents'),
    reducedToCents: integer('reduced_to_cents'),
    reducedByTransitionId: uuid('reduced_by_transition_id').references(() => caseTransitions.id),
    imposedOn: date('imposed_on', { mode: 'string' }).notNull(),
    court: text('court'),
    docket: text('docket'),
    judgmentStepId: uuid('judgment_step_id').references(() => orderCourtSteps.id),
    counselOutcomeId: uuid('counsel_outcome_id').references(() => counselOutcomes.id),
    citationId: uuid('citation_id').references(() => citations.id),
    recordedBy: uuid('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('enforcement_fines_case_idx').on(t.caseId),
    check(
      'enforcement_fines_amount_positive',
      sql`${t.amountCents} > 0 or (${t.amountCents} >= 0 and ${t.perDayCents} > 0 and ${t.accruesFrom} is not null)`,
    ),
    check('enforcement_fines_reduced_not_negative', sql`${t.reducedToCents} >= 0`),
    check('enforcement_fines_cap_positive', sql`${t.capCents} > 0`),
    check(
      'enforcement_fines_one_basis',
      sql`num_nonnulls(${t.judgmentStepId}, ${t.counselOutcomeId}, ${t.citationId}) = 1`,
    ),
    check(
      'enforcement_fines_court_named',
      sql`${t.citationId} is not null or (${t.court} is not null and ${t.docket} is not null)`,
    ),
    check(
      'enforcement_fines_recorder',
      sql`${t.citationId} is not null or ${t.recordedBy} is not null`,
    ),
  ],
)
