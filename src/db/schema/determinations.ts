import { date, jsonb, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core'
import { applications } from './projects'

export const determinationAnswers = pgTable(
  'determination_answers',
  {
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    determinationKey: text('determination_key').notNull(),
    answer: text('answer').notNull(),
    reference: text('reference'),
    suggested: jsonb('suggested'),
    reason: text('reason'),
    supplierKey: text('supplier_key'),
    determinedOn: date('determined_on', { mode: 'string' }).notNull(),
    determinedBy: uuid('determined_by').notNull(),
  },
  (t) => [primaryKey({ columns: [t.applicationId, t.determinationKey] })],
)
