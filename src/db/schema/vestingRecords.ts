import { sql } from 'drizzle-orm'
import { date, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { caseLinks } from './caseLinks'
import { caseEvents } from './lifecycle'
import { parcels } from './parcels'

export const vestingRecords = pgTable(
  'vesting_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    vestingKind: text('vesting_kind').notNull(),
    fixedOn: date('fixed_on', { mode: 'string' }).notNull(),
    fixedByEventId: uuid('fixed_by_event_id').references(() => caseEvents.id),
    sourceLinkId: uuid('source_link_id').references(() => caseLinks.id),
    parcelId: uuid('parcel_id').references(() => parcels.id),
    termEndsOn: date('term_ends_on', { mode: 'string' }),
    endedOn: date('ended_on', { mode: 'string' }),
    endedByEventId: uuid('ended_by_event_id'),
    endedReason: text('ended_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('vesting_records_case_idx').on(t.caseKind, t.caseId),
    index('vesting_records_open_parcel_idx').on(t.parcelId).where(sql`${t.endedOn} is null`),
  ],
)
