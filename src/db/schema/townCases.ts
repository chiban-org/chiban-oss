import { date, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'

export const townCases = pgTable('town_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  number: text('number').notNull().unique(),
  subject: text('subject').notNull(),
  applicantName: text('applicant_name'),
  filedOn: date('filed_on', { mode: 'string' }).notNull(),
  lifecycleKey: text('lifecycle_key').notNull(),
  lifecycleVersion: integer('lifecycle_version').notNull(),
  state: text('state').notNull(),
  stateCategory: text('state_category', { enum: STATE_CATEGORIES }).notNull(),
  rowVersion: integer('row_version').notNull().default(0),
  createdBy: uuid('created_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
