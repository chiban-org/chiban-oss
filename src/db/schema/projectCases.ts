import { date, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { projects } from './projects'

export const projectCases = pgTable('project_cases', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id')
    .notNull()
    .unique()
    .references(() => projects.id),
  lifecycleKey: text('lifecycle_key').notNull(),
  lifecycleVersion: integer('lifecycle_version').notNull(),
  state: text('state').notNull(),
  stateCategory: text('state_category', { enum: STATE_CATEGORIES }).notNull(),
  rowVersion: integer('row_version').notNull().default(0),
  createdOn: date('created_on', { mode: 'string' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
