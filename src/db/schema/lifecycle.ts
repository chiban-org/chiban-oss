import {
  type AnyPgColumn,
  bigserial,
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
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { CASE_EVENT_SOURCES } from '@/features/lifecycle/runner/types'

export const caseTransitions = pgTable(
  'case_transitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seq: bigserial('seq', { mode: 'number' }).notNull().unique(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    lifecycleKey: text('lifecycle_key').notNull(),
    lifecycleVersion: integer('lifecycle_version').notNull(),
    transitionKey: text('transition_key').notNull(),
    fromState: text('from_state').notNull(),
    toState: text('to_state'),
    outcome: text('outcome'),
    stepType: text('step_type').notNull(),
    payload: jsonb('payload').notNull().default({}),
    decidedBy: jsonb('decided_by').notNull(),
    recordedBy: uuid('recorded_by'),
    effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
    firedOn: date('fired_on', { mode: 'string' }),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    settingVersions: jsonb('setting_versions').notNull().default({}),
    supersededBy: uuid('superseded_by'),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
  },
  (t) => [index('case_transitions_case_idx').on(t.caseKind, t.caseId)],
)

export const caseEvents = pgTable(
  'case_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seq: bigserial('seq', { mode: 'number' }).notNull().unique(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    eventKey: text('event_key').notNull(),
    effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
    source: text('source', { enum: CASE_EVENT_SOURCES }).notNull(),
    sourceId: uuid('source_id'),
    payload: jsonb('payload').notNull().default({}),
    deliveredFrom: uuid('delivered_from').references((): AnyPgColumn => caseEvents.id),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('case_events_case_idx').on(t.caseKind, t.caseId),
    index('case_events_key_idx').on(t.eventKey),
    uniqueIndex('case_events_delivered_once_idx').on(t.caseKind, t.caseId, t.deliveredFrom),
  ],
)
