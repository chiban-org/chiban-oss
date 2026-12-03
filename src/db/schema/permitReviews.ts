import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { boardMeetings } from './boards'
import { clocks } from './clocks'
import { applications } from './projects'

export const PERMIT_REVIEW_RESULTS = [
  'compliant',
  'not_compliant',
  'permanently_satisfied',
] as const

export const permitReviews = pgTable(
  'permit_reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    clockId: uuid('clock_id')
      .notNull()
      .references(() => clocks.id),
    result: text('result', { enum: PERMIT_REVIEW_RESULTS }).notNull(),
    reviewedOn: date('reviewed_on', { mode: 'string' }).notNull(),
    noncompliance: text('noncompliance'),
    reportDocumentId: uuid('report_document_id'),
    reportedOn: date('reported_on', { mode: 'string' }),
    landownerCopiedOn: date('landowner_copied_on', { mode: 'string' }),
    requestedOn: date('requested_on', { mode: 'string' }),
    satisfactionFacts: text('satisfaction_facts'),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('permit_reviews_clock_idx').on(t.clockId),
    index('permit_reviews_application_idx').on(t.applicationId),
    check(
      'permit_reviews_report_shape',
      sql`(${t.result} = 'not_compliant') = (${t.reportedOn} is not null and ${t.landownerCopiedOn} is not null and ${t.landownerCopiedOn} = ${t.reportedOn} and ${t.reportDocumentId} is not null and ${t.noncompliance} is not null)`,
    ),
    check(
      'permit_reviews_satisfied_shape',
      sql`(${t.result} = 'permanently_satisfied') = (${t.requestedOn} is not null and ${t.satisfactionFacts} is not null)`,
    ),
  ],
)

export const permitReviewHearings = pgTable(
  'permit_review_hearings',
  {
    reviewId: uuid('review_id')
      .primaryKey()
      .references(() => permitReviews.id),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => boardMeetings.id),
    noticeClockId: uuid('notice_clock_id').references(() => clocks.id),
    noticeSentOn: date('notice_sent_on', { mode: 'string' }),
    noticeDocumentId: uuid('notice_document_id'),
    boardDecidedOn: date('board_decided_on', { mode: 'string' }),
    reportTrue: boolean('report_true'),
    noStepsTaken: boolean('no_steps_taken'),
    authorizesRevocation: boolean('authorizes_revocation'),
    findings: text('findings'),
    officialActedOn: date('official_acted_on', { mode: 'string' }),
    officialAction: text('official_action', { enum: ['revoked', 'not_revoked'] }),
    scheduledBy: uuid('scheduled_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'permit_review_hearings_authorization',
      sql`${t.authorizesRevocation} is not true or (${t.reportTrue} is true and ${t.noStepsTaken} is true)`,
    ),
    check(
      'permit_review_hearings_official',
      sql`${t.officialAction} is null or ${t.authorizesRevocation} is true`,
    ),
  ],
)
