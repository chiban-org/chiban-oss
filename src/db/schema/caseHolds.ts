import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { caseTransitions } from './lifecycle'

export const caseHolds = pgTable(
  'case_holds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    holdKind: text('hold_kind').notNull(),
    sourceKind: text('source_kind', {
      enum: [...CASE_KINDS, 'development_hold', 'escrow_account'],
    }).notNull(),
    sourceId: uuid('source_id').notNull(),
    placedOn: date('placed_on', { mode: 'string' }).notNull(),
    releasedOn: date('released_on', { mode: 'string' }),
    placedByTransitionId: uuid('placed_by_transition_id').references(() => caseTransitions.id),
    releasedByTransitionId: uuid('released_by_transition_id').references(() => caseTransitions.id),
    releaseSource: text('release_source'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('case_holds_case_idx').on(t.caseKind, t.caseId)],
)
