import { sql } from 'drizzle-orm'
import {
  date,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { enforcementCases } from './enforcement'
import { parcels } from './parcels'
import { applications } from './projects'

export const developmentHolds = pgTable(
  'development_holds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parcelId: uuid('parcel_id')
      .notNull()
      .references(() => parcels.id),
    caseId: uuid('case_id')
      .notNull()
      .references(() => enforcementCases.id),
    placedOn: date('placed_on', { mode: 'string' }).notNull(),
    placedBy: uuid('placed_by').notNull(),
    releasedOn: date('released_on', { mode: 'string' }),
    releasedBy: uuid('released_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('development_holds_case_idx').on(t.caseId),
    uniqueIndex('development_holds_active_parcel_idx')
      .on(t.parcelId)
      .where(sql`${t.releasedOn} is null`),
  ],
)
