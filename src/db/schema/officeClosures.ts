import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { users } from './identity'

export const officeClosures = pgTable(
  'office_closures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind', {
      enum: ['one_off', 'observed_holiday', 'town_legal_holiday', 'booking_closed_holiday'],
    }).notNull(),
    closedOn: date('closed_on', { mode: 'string' }),
    holidayKey: text('holiday_key'),
    reason: text('reason'),
    closesBooking: boolean('closes_booking'),
    addedOn: date('added_on', { mode: 'string' }).notNull(),
    addedBy: uuid('added_by')
      .notNull()
      .references(() => users.id),
    removedOn: date('removed_on', { mode: 'string' }),
    removedBy: uuid('removed_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'office_closures_shape',
      sql`(${t.kind} = 'one_off' AND ${t.closedOn} IS NOT NULL AND ${t.holidayKey} IS NULL AND ${t.reason} IS NOT NULL) OR (${t.kind} = 'observed_holiday' AND ${t.holidayKey} IS NOT NULL AND ${t.closedOn} IS NULL) OR (${t.kind} = 'town_legal_holiday' AND ${t.closedOn} IS NOT NULL AND ${t.holidayKey} IS NULL AND ${t.reason} IS NOT NULL AND ${t.closesBooking} IS NOT NULL) OR (${t.kind} = 'booking_closed_holiday' AND ${t.holidayKey} IS NOT NULL AND ${t.closedOn} IS NULL)`,
    ),
    check(
      'office_closures_removed_after_added',
      sql`${t.removedOn} IS NULL OR ${t.removedOn} >= ${t.addedOn}`,
    ),
    uniqueIndex('office_closures_active_day_uq')
      .on(t.closedOn)
      .where(sql`${t.kind} = 'one_off' AND ${t.removedOn} IS NULL`),
    uniqueIndex('office_closures_active_holiday_uq')
      .on(t.holidayKey)
      .where(sql`${t.kind} = 'observed_holiday' AND ${t.removedOn} IS NULL`),
    uniqueIndex('office_closures_active_legal_day_uq')
      .on(t.closedOn)
      .where(sql`${t.kind} = 'town_legal_holiday' AND ${t.removedOn} IS NULL`),
    uniqueIndex('office_closures_active_booking_holiday_uq')
      .on(t.holidayKey)
      .where(sql`${t.kind} = 'booking_closed_holiday' AND ${t.removedOn} IS NULL`),
  ],
)
