import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { GUARANTEE_KINDS } from '@/features/lifecycle/vocabulary/steps/keys'
import { documents } from '../documents'
import { caseTransitions } from '../lifecycle'

export const performanceGuarantees = pgTable(
  'performance_guarantees',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    kind: text('kind', { enum: GUARANTEE_KINDS }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    heldCents: integer('held_cents').notNull(),
    postedOn: date('posted_on', { mode: 'string' }).notNull(),
    expiresOn: date('expires_on', { mode: 'string' }),
    releasedOn: date('released_on', { mode: 'string' }),
    postedByTransitionId: uuid('posted_by_transition_id')
      .notNull()
      .references(() => caseTransitions.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('performance_guarantees_case_idx').on(t.caseKind, t.caseId),
    check(
      'performance_guarantees_amounts_check',
      sql`${t.amountCents} > 0 and ${t.heldCents} between 0 and ${t.amountCents}`,
    ),
    check(
      'performance_guarantees_released_check',
      sql`(${t.releasedOn} is null) = (${t.heldCents} > 0)`,
    ),
  ],
)

export const caseCertificates = pgTable(
  'case_certificates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    certificateKind: text('certificate_kind').notNull(),
    number: text('number').notNull(),
    issuedOn: date('issued_on', { mode: 'string' }).notNull(),
    issuedByTransitionId: uuid('issued_by_transition_id')
      .notNull()
      .references(() => caseTransitions.id),
    documentId: uuid('document_id').references(() => documents.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('case_certificates_one_per_kind_uq').on(t.caseKind, t.caseId, t.certificateKind),
    uniqueIndex('case_certificates_number_uq').on(t.number),
  ],
)
