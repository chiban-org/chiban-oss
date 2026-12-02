import { date, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import {
  NONE_REASONS,
  PLAN_FINDINGS,
  RECOMMENDATION_RESULTS,
} from '@/features/mapAmendments/recommendationTypes'
import { boardMeetings } from './boards'
import type { DecisionCondition, DecisionVotes } from './decisions'
import { hearings } from './hearings'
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
