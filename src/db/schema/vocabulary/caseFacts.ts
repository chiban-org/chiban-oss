import { date, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { caseTransitions } from '../lifecycle'

export const caseParticipants = pgTable(
  'case_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    name: text('name').notNull(),
    address: text('address'),
    mode: text('mode', { enum: ['oral', 'written'] }).notNull(),
    source: text('source', { enum: ['hearing', 'comment_period'] }).notNull(),
    sourceTransitionId: uuid('source_transition_id').references(() => caseTransitions.id),
    participatedOn: date('participated_on', { mode: 'string' }).notNull(),
  },
  (t) => [index('case_participants_case_idx').on(t.caseKind, t.caseId)],
)

export const requesterLimits = pgTable(
  'requester_limits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterKey: text('requester_key').notNull(),
    maxOpen: integer('max_open').notNull(),
    orderedOn: date('ordered_on', { mode: 'string' }).notNull(),
    expiresOn: date('expires_on', { mode: 'string' }),
    court: text('court').notNull(),
    docket: text('docket').notNull(),
    documentId: uuid('document_id'),
    recordedBy: uuid('recorded_by'),
  },
  (t) => [index('requester_limits_key_idx').on(t.requesterKey)],
)
