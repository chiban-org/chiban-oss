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
import { boardMeetings } from './boards'
import type { DecisionCondition, DecisionVotes } from './decisions'
import { documents } from './documents'
import { hearings } from './hearings'
import { legislativeHearings } from './legislativeHearings'
import { applications } from './projects'

const RECOMMENDATION_RESULTS = [
  'approve',
  'approve_with_conditions',
  'disapprove',
  'tie',
  'none',
] as const
const NONE_REASONS = ['lapsed', 'tie_unbroken'] as const
const PLAN_FINDINGS = [
  'agrees_with_plan',
  'existing_zoning_inappropriate',
  'major_changes_unanticipated',
] as const
const LEGISLATIVE_RESULTS = ['adopted', 'adopted_with_conditions', 'denied'] as const
const LEGISLATIVE_PATHS = ['adopted_recommendation', 'commission_record', 'own_hearing'] as const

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
