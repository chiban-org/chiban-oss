import { bigint, date, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { caseLifecycleColumns } from './caseColumns'

export const recordedInstruments = pgTable('recorded_instruments', {
  id: uuid('id').primaryKey().defaultRandom(),
  instrumentKind: text('instrument_kind').notNull(),
  recordedOn: date('recorded_on', { mode: 'string' }),
  amountCents: bigint('amount_cents', { mode: 'number' }),
  book: text('book'),
  page: text('page'),
  ...caseLifecycleColumns(),
  rowVersion: integer('row_version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
