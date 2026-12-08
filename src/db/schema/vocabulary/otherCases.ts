import { date, index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { PARTY_STATUSES } from '@/features/lifecycle/vocabulary/otherCases/partyFact'

export const registeredParties = pgTable(
  'registered_parties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partyKind: text('party_kind').notNull(),
    name: text('name').notNull(),
    credential: text('credential'),
    credentialExpiresOn: date('credential_expires_on', { mode: 'string' }),
    status: text('status', { enum: PARTY_STATUSES }).notNull().default('active'),
    registeredOn: date('registered_on', { mode: 'string' }).notNull(),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('registered_parties_kind_idx').on(t.partyKind)],
)

export const caseSubjectParties = pgTable(
  'case_subject_parties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    partyId: uuid('party_id')
      .notNull()
      .references(() => registeredParties.id),
    role: text('role').notNull(),
    linkedBy: uuid('linked_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('case_subject_parties_once_idx').on(t.caseKind, t.caseId, t.partyId, t.role),
    index('case_subject_parties_party_idx').on(t.partyId, t.role),
  ],
)
