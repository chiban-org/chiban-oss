import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { applications } from './projects'

export const noticeLocations = pgTable('notice_locations', {
  applicationId: uuid('application_id')
    .primaryKey()
    .references(() => applications.id),
  geographicDescription: text('geographic_description'),
  crossStreets: text('cross_streets').notNull(),
  atIntersection: boolean('at_intersection').notNull().default(false),
  recordedBy: uuid('recorded_by').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
})
