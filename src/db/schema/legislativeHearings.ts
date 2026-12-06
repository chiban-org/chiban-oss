import { date, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { noticeSets } from './notices'
import { applications } from './projects'

export const legislativeHearings = pgTable(
  'legislative_hearings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    hearingOn: date('hearing_on', { mode: 'string' }).notNull(),
    startsAtMinute: integer('starts_at_minute'),
    location: text('location'),
    status: text('status', { enum: ['scheduled', 'moved', 'held'] }).notNull(),
    movedTo: uuid('moved_to'),
    noticeSetId: uuid('notice_set_id')
      .notNull()
      .references(() => noticeSets.id),
    heldOn: date('held_on', { mode: 'string' }),
    recordedBy: uuid('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('legislative_hearings_application_idx').on(t.applicationId)],
)

export type LegislativeHearingRow = typeof legislativeHearings.$inferSelect
