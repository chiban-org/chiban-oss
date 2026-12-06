import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'

export const DISQUALIFICATION_KINDS = ['recused', 'objection_sustained'] as const
export type DisqualificationKind = (typeof DISQUALIFICATION_KINDS)[number]

export const caseDisqualifications = pgTable(
  'case_disqualifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    userId: uuid('user_id').notNull(),
    ground: text('ground').notNull(),
    kind: text('kind', { enum: DISQUALIFICATION_KINDS }).notNull(),
    recordedBy: uuid('recorded_by').notNull(),
    recordedOn: date('recorded_on', { mode: 'string' }).notNull(),
    withdrawnOn: date('withdrawn_on', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('case_disqualifications_case_idx').on(t.caseKind, t.caseId)],
)
