import { sql } from 'drizzle-orm'
import {
  check,
  date,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { clocks } from './clocks'
import { applications } from './projects'

export const FOLLOW_UP_KINDS = ['restriction_certificate', 'map_update'] as const
export type FollowUpKind = (typeof FOLLOW_UP_KINDS)[number]

export const followUpFilings = pgTable(
  'follow_up_filings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    clockId: uuid('clock_id')
      .notNull()
      .references(() => clocks.id),
    kind: text('kind', { enum: FOLLOW_UP_KINDS }).notNull(),
    filedOn: date('filed_on', { mode: 'string' }).notNull(),
    reference: text('reference').notNull(),
    documentId: uuid('document_id').notNull(),
    releasesFilingId: uuid('releases_filing_id'),
    releaseFiledOn: date('release_filed_on', { mode: 'string' }),
    releaseReference: text('release_reference'),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('follow_up_filings_clock_idx').on(t.clockId),
    index('follow_up_filings_application_idx').on(t.applicationId),
    check(
      'follow_up_filings_release_shape',
      sql`(${t.releasesFilingId} is null) = (${t.releaseFiledOn} is null) and (${t.releaseFiledOn} is null) = (${t.releaseReference} is null)`,
    ),
    check(
      'follow_up_filings_release_kind',
      sql`${t.kind} = 'restriction_certificate' or ${t.releasesFilingId} is null`,
    ),
  ],
)

export const followUpReleases = pgTable(
  'follow_up_releases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    releasesFilingId: uuid('releases_filing_id')
      .notNull()
      .references(() => followUpFilings.id),
    releasedOn: date('released_on', { mode: 'string' }).notNull(),
    reference: text('reference').notNull(),
    documentId: uuid('document_id').notNull(),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('follow_up_releases_filing_idx').on(t.releasesFilingId),
    index('follow_up_releases_application_idx').on(t.applicationId),
  ],
)
