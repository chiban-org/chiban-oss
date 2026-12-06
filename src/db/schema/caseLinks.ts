import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { caseTransitions } from './lifecycle'

export const caseLinks = pgTable(
  'case_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    linkKind: text('link_kind').notNull(),
    fromKind: text('from_kind', { enum: CASE_KINDS }).notNull(),
    fromId: uuid('from_id').notNull(),
    toKind: text('to_kind', { enum: CASE_KINDS }).notNull(),
    toId: uuid('to_id').notNull(),
    targetTransitionId: uuid('target_transition_id').references(() => caseTransitions.id),
    createdOn: date('created_on', { mode: 'string' }).notNull(),
    endedOn: date('ended_on', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('case_links_to_idx').on(t.toKind, t.toId),
    index('case_links_from_idx').on(t.fromKind, t.fromId),
  ],
)
