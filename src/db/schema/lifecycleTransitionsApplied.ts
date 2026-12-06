import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const lifecycleTransitionsApplied = pgTable('lifecycle_transitions_applied', {
  id: text('id').primaryKey(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
  appliedBy: text('applied_by').notNull(),
  affected: integer('affected').notNull(),
})
