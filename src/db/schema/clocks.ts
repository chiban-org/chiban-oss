import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { caseHolds } from './caseHolds'
import { documents } from './documents'
import { applications } from './projects'

export const CLOCK_LENGTH_UNITS = [
  'days',
  'months',
  'business_days',
  'none',
  'stated_date',
  'hours',
] as const

export const clocks = pgTable(
  'clocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseKind: text('case_kind', { enum: CASE_KINDS }).notNull(),
    caseId: uuid('case_id').notNull(),
    startedByEventSeq: bigint('started_by_event_seq', { mode: 'number' }),
    ruleKey: text('rule_key').notNull(),
    ruleVersion: integer('rule_version').notNull(),
    packVersion: text('pack_version').notNull(),
    startEvent: text('start_event').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    lengthValue: integer('length_value'),
    lengthUnit: text('length_unit', { enum: CLOCK_LENGTH_UNITS }).notNull(),
    countingMethod: text('counting_method').notNull(),
    countingProfile: text('counting_profile'),
    computedDue: date('computed_due', { mode: 'string' }),
    currentDue: date('current_due', { mode: 'string' }),
    targetDue: date('target_due', { mode: 'string' }),
    rolledFrom: date('rolled_from', { mode: 'string' }),
    status: text('status', {
      enum: ['running', 'met', 'overdue', 'stopped', 'superseded', 'lapsed'],
    })
      .notNull()
      .default('running'),
    metOn: date('met_on', { mode: 'string' }),
    source: text('source', { enum: ['pack_rule', 'town_setting'] }).notNull(),
    replacedDue: date('replaced_due', { mode: 'string' }),
    supersededBy: uuid('superseded_by'),
    supersededReason: text('superseded_reason'),
    instanceKey: text('instance_key'),
    startAt: timestamp('start_at', { withTimezone: true }),
    dueAt: timestamp('due_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('clocks_case_idx').on(t.caseKind, t.caseId),
    index('clocks_status_idx').on(t.status),
    check(
      'clocks_due_shape_check',
      sql`(${t.computedDue} is null) = (${t.currentDue} is null) and ((${t.lengthUnit} = 'none') = (${t.currentDue} is null)) and (${t.lengthValue} is null) = (${t.lengthUnit} in ('none', 'stated_date'))`,
    ),
    check('clocks_instants_check', sql`(${t.startAt} is null) = (${t.dueAt} is null)`),
  ],
)

export const clockPauses = pgTable(
  'clock_pauses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clockId: uuid('clock_id')
      .notNull()
      .references(() => clocks.id),
    holdId: uuid('hold_id')
      .notNull()
      .references(() => caseHolds.id),
    pausedOn: date('paused_on', { mode: 'string' }).notNull(),
    resumedOn: date('resumed_on', { mode: 'string' }),
    settled: boolean('settled').notNull().default(false),
  },
  (t) => [index('clock_pauses_clock_idx').on(t.clockId)],
)

export const clockAdjustments = pgTable(
  'clock_adjustments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clockId: uuid('clock_id')
      .notNull()
      .references(() => clocks.id),
    kind: text('kind', {
      enum: [
        'extension',
        'waiver',
        'renewal',
        'tolling',
        'statutory_exception',
        'statutory_floor',
        'version_election',
      ],
    }).notNull(),
    days: integer('days'),
    newDue: date('new_due', { mode: 'string' }),
    reason: text('reason').notNull(),
    legalAuthority: jsonb('legal_authority'),
    applicantConsent: boolean('applicant_consent').notNull().default(false),
    evidenceDocumentId: uuid('evidence_document_id').references(() => documents.id),
    supersededBy: uuid('superseded_by'),
    extensionKind: text('extension_kind'),
    switchesOffConsequence: boolean('switches_off_consequence').notNull().default(false),
    consentDocumentIds: jsonb('consent_document_ids'),
    groupId: uuid('group_id'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('clock_adjustments_clock_idx').on(t.clockId)],
)
