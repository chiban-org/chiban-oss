import { sql } from 'drizzle-orm'
import { boolean, date, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'

export const caseDisclosures = pgTable(
  'case_disclosures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    source: text('source', { enum: ['override', 'rule'] }).notNull(),
    disclosed: boolean('disclosed').notNull(),
    ground: text('ground'),
    decidedBy: uuid('decided_by'),
    decidedOn: date('decided_on', { mode: 'string' }).notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('case_disclosures_live_idx')
      .on(t.caseKind, t.caseId, t.source)
      .where(sql`${t.supersededAt} is null`),
  ],
)
