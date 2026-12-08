import { date, index, pgTable, text, uuid } from 'drizzle-orm/pg-core'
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
