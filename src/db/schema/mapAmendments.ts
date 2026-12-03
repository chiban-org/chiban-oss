import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import {
  LEGISLATIVE_PATHS,
  LEGISLATIVE_RESULTS,
  NONE_REASONS,
  PLAN_FINDINGS,
  RECOMMENDATION_RESULTS,
} from '@/features/mapAmendments/recommendationTypes'
import { boardMeetings } from './boards'
import type { DecisionCondition, DecisionVotes } from './decisions'
import { documents } from './documents'
import { hearings } from './hearings'
import { noticeSets } from './notices'
import { applications } from './projects'

export const mapAmendmentRecommendations = pgTable(
  'map_amendment_recommendations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    result: text('result', { enum: RECOMMENDATION_RESULTS }).notNull(),
    noneReason: text('none_reason', { enum: NONE_REASONS }),
    hearingId: uuid('hearing_id').references(() => hearings.id),
    meetingId: uuid('meeting_id').references(() => boardMeetings.id),
    votedOn: date('voted_on', { mode: 'string' }).notNull(),
    conditions: jsonb('conditions').$type<DecisionCondition[]>().notNull().default([]),
    findings: text('findings'),
    planFinding: text('plan_finding', { enum: PLAN_FINDINGS }),
    evidenceSummary: text('evidence_summary'),
    votes: jsonb('votes').$type<DecisionVotes>(),
    recordedBy: uuid('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('map_amendment_recommendations_application_idx').on(t.applicationId)],
)

export type RecommendationRow = typeof mapAmendmentRecommendations.$inferSelect

export const legislativeTransmittals = pgTable('legislative_transmittals', {
  applicationId: uuid('application_id')
    .primaryKey()
    .references(() => applications.id),
  transmittedOn: date('transmitted_on', { mode: 'string' }).notNull(),
  recordedBy: uuid('recorded_by').notNull(),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
})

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

export const legislativeActions = pgTable(
  'legislative_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    recommendationId: uuid('recommendation_id')
      .notNull()
      .references(() => mapAmendmentRecommendations.id),
    votedOn: date('voted_on', { mode: 'string' }).notNull(),
    result: text('result', { enum: LEGISLATIVE_RESULTS }).notNull(),
    path: text('path', { enum: LEGISLATIVE_PATHS }).notNull(),
    legislativeHearingId: uuid('legislative_hearing_id').references(() => legislativeHearings.id),
    conditions: jsonb('conditions').$type<DecisionCondition[]>().notNull().default([]),
    findings: text('findings'),
    planFinding: text('plan_finding', { enum: PLAN_FINDINGS }),
    votesYes: integer('votes_yes').notNull(),
    votesNo: integer('votes_no').notNull(),
    bodySize: integer('body_size').notNull(),
    override: boolean('override').notNull(),
    tieAdoption: boolean('tie_adoption').notNull(),
    late: boolean('late').notNull().default(false),
    recordedBy: uuid('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('legislative_actions_application_idx').on(t.applicationId)],
)

export type LegislativeActionRow = typeof legislativeActions.$inferSelect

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

export const REVIEW_REQUESTERS = ['aggrieved_person', 'legislative_body'] as const

export const legislativeReviewRequests = pgTable(
  'legislative_review_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    recommendationId: uuid('recommendation_id')
      .notNull()
      .references(() => mapAmendmentRecommendations.id),
    filedOn: date('filed_on', { mode: 'string' }).notNull(),
    requestedBy: text('requested_by', { enum: REVIEW_REQUESTERS }).notNull(),
    requesterName: text('requester_name').notNull(),
    documentId: uuid('document_id').references(() => documents.id),
    recordedBy: uuid('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('legislative_review_requests_application_idx').on(t.applicationId)],
)

export type ReviewRequestRow = typeof legislativeReviewRequests.$inferSelect
