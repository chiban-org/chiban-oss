import { sql } from 'drizzle-orm'
import { date, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { parcels } from './parcels'

export const parcelAreas = pgTable(
  'parcel_areas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parcelId: uuid('parcel_id')
      .notNull()
      .references(() => parcels.id),
    areaKind: text('area_kind').notNull(),
    splitAreas: jsonb('split_areas').$type<string[]>(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    validTo: date('valid_to', { mode: 'string' }),
    setByTransitionId: uuid('set_by_transition_id'),
    recordedBy: uuid('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('parcel_areas_one_open_idx').on(t.parcelId).where(sql`${t.validTo} is null`)],
)
