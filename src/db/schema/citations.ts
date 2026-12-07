import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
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
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { CITATION_SERVICE_METHODS } from '@/features/packs/schema/enforcement'
import { boardMeetings } from './boards'
import { caseLifecycleColumns, caseTransitionColumn } from './caseColumns'
import { documents } from './documents'
import { enforcementCases } from './enforcement'
import { violationFindings } from './enforcementOrders'

export const citationFineSchedule = pgTable(
  'citation_fine_schedule',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    offerKey: text('offer_key').notNull(),
    ordinanceSection: text('ordinance_section').notNull(),
    label: text('label').notNull(),
    fineCents: integer('fine_cents'),
    uncontestedFineCents: integer('uncontested_fine_cents'),
    contestedMaxCents: integer('contested_max_cents'),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    effectiveTo: date('effective_to', { mode: 'string' }),
    civilOffenseConfirmedBy: uuid('civil_offense_confirmed_by').notNull(),
    civilOffenseConfirmedAt: timestamp('civil_offense_confirmed_at', {
      withTimezone: true,
    }).notNull(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('citation_fine_schedule_offer_idx').on(t.offerKey),
    check(
      'citation_fine_schedule_one_model',
      sql`(${t.fineCents} is not null and ${t.fineCents} > 0 and ${t.uncontestedFineCents} is null and ${t.contestedMaxCents} is null) or (${t.fineCents} is null and ${t.uncontestedFineCents} is not null and ${t.contestedMaxCents} is not null and ${t.uncontestedFineCents} > 0 and ${t.contestedMaxCents} > ${t.uncontestedFineCents})`,
    ),
    check(
      'citation_fine_schedule_dates',
      sql`${t.effectiveTo} is null or ${t.effectiveTo} > ${t.effectiveFrom}`,
    ),
  ],
)

export type FineEntryRow = typeof citationFineSchedule.$inferSelect

export const CITATION_STATUSES = [
  'issued',
  'paid',
  'hearing_requested',
  'final_order',
  'withdrawn',
] as const
export type CitationStatus = (typeof CITATION_STATUSES)[number]
export const CITATION_RESPONSE_KINDS = ['paid', 'hearing_requested'] as const
export type CitationResponseKind = (typeof CITATION_RESPONSE_KINDS)[number]

export const citations = pgTable(
  'citations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => enforcementCases.id),
    findingId: uuid('finding_id')
      .notNull()
      .references(() => violationFindings.id),
    fineEntryId: uuid('fine_entry_id')
      .notNull()
      .references(() => citationFineSchedule.id),
    number: text('number').notNull().unique(),
    ruleKey: text('rule_key').notNull(),
    ruleVersion: integer('rule_version').notNull(),
    status: text('status', { enum: CITATION_STATUSES }).notNull().default('issued'),
    ...caseLifecycleColumns(),
    issuedOn: date('issued_on', { mode: 'string' }).notNull(),
    issuedAtMinute: integer('issued_at_minute').notNull(),
    violatorName: text('violator_name').notNull(),
    violatorAddress: text('violator_address').notNull(),
    offenseOn: date('offense_on', { mode: 'string' }).notNull(),
    offenseAtMinute: integer('offense_at_minute').notNull(),
    facts: text('facts').notNull(),
    ordinanceSection: text('ordinance_section').notNull(),
    fineLabel: text('fine_label').notNull(),
    fineCents: integer('fine_cents'),
    uncontestedFineCents: integer('uncontested_fine_cents'),
    contestedMaxCents: integer('contested_max_cents'),
    officerId: uuid('officer_id').notNull(),
    officerName: text('officer_name').notNull(),
    serviceMethod: text('service_method', { enum: CITATION_SERVICE_METHODS }).notNull(),
    violatorAbsent: boolean('violator_absent').notNull().default(false),
    postingAttempts: text('posting_attempts'),
    deliveredToOfficialName: text('delivered_to_official_name').notNull(),
    deliveredToOfficialOn: date('delivered_to_official_on', { mode: 'string' }).notNull(),
    responseDue: jsonb('response_due').$type<SubjectDue>().notNull(),
    responseKind: text('response_kind', { enum: CITATION_RESPONSE_KINDS }),
    responseReceivedOn: date('response_received_on', { mode: 'string' }),
    withdrawnReason: text('withdrawn_reason'),
    documentId: uuid('document_id').references(() => documents.id),
    rowVersion: integer('row_version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('citations_case_idx').on(t.caseId),
    check(
      'citations_minutes',
      sql`${t.issuedAtMinute} between 0 and 1439 and ${t.offenseAtMinute} between 0 and 1439`,
    ),
    check(
      'citations_absent_for_adult',
      sql`${t.serviceMethod} <> 'adult_on_premises' or ${t.violatorAbsent}`,
    ),
    check(
      'citations_attempts_for_posting',
      sql`${t.serviceMethod} <> 'posting' or ${t.postingAttempts} is not null`,
    ),
  ],
)

export type CitationRow = typeof citations.$inferSelect

export const FINAL_ORDER_KINDS = [
  'default_no_response',
  'default_no_appearance',
  'hearing_upheld',
  'hearing_dismissed',
] as const
export type FinalOrderKind = (typeof FINAL_ORDER_KINDS)[number]
export const FINAL_NOTICE_METHODS = [
  'first_class_mail',
  'certified_mail',
  'personal_delivery',
  'left_at_residence',
] as const
export type FinalNoticeMethod = (typeof FINAL_NOTICE_METHODS)[number]
export const REMEDY_RESULTS = ['remedied', 'not_remedied'] as const

export const CITATION_HEARING_STATUSES = ['scheduled', 'held', 'moved', 'cancelled'] as const

export const citationHearings = pgTable(
  'citation_hearings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseTransitionId: caseTransitionColumn(),
    citationId: uuid('citation_id')
      .notNull()
      .references(() => citations.id),
    meetingId: uuid('meeting_id')
      .notNull()
      .references(() => boardMeetings.id),
    status: text('status', { enum: CITATION_HEARING_STATUSES }).notNull().default('scheduled'),
    noticeDue: jsonb('notice_due').$type<SubjectDue>().notNull(),
    noticeSentOn: date('notice_sent_on', { mode: 'string' }),
    noticeMethod: text('notice_method', { enum: FINAL_NOTICE_METHODS }),
    noticedStartsAtMinute: integer('noticed_starts_at_minute'),
    noticedLocation: text('noticed_location'),
    appeared: boolean('appeared'),
    scheduledBy: uuid('scheduled_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('citation_hearings_scheduled_idx')
      .on(t.citationId)
      .where(sql`${t.status} = 'scheduled'`),
  ],
)

export type CitationHearingRow = typeof citationHearings.$inferSelect

export const citationFinalOrders = pgTable(
  'citation_final_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseTransitionId: caseTransitionColumn(),
    citationId: uuid('citation_id')
      .notNull()
      .references(() => citations.id),
    hearingId: uuid('hearing_id').references(() => citationHearings.id),
    kind: text('kind', { enum: FINAL_ORDER_KINDS }).notNull(),
    enteredOn: date('entered_on', { mode: 'string' }).notNull(),
    findings: text('findings'),
    fineCents: integer('fine_cents'),
    remedyText: text('remedy_text'),
    remedyDueOn: date('remedy_due_on', { mode: 'string' }),
    fineIfNotRemediedCents: integer('fine_if_not_remedied_cents'),
    remedyResult: text('remedy_result', { enum: REMEDY_RESULTS }),
    remedyResultOn: date('remedy_result_on', { mode: 'string' }),
    appealWaived: boolean('appeal_waived').notNull(),
    appealDue: jsonb('appeal_due').$type<SubjectDue>(),
    appealFiledOn: date('appeal_filed_on', { mode: 'string' }),
    noticeSentOn: date('notice_sent_on', { mode: 'string' }),
    noticeMethod: text('notice_method', { enum: FINAL_NOTICE_METHODS }),
    documentId: uuid('document_id').references(() => documents.id),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    supersededReason: text('superseded_reason'),
    enteredBy: uuid('entered_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('citation_final_orders_live_idx')
      .on(t.citationId)
      .where(sql`${t.supersededAt} is null`),
    check(
      'citation_final_orders_waiver',
      sql`${t.appealWaived} = (${t.kind} in ('default_no_response', 'default_no_appearance')) and ${t.appealWaived} = (${t.appealDue} is null)`,
    ),
    check(
      'citation_final_orders_findings',
      sql`${t.kind} not in ('hearing_upheld', 'hearing_dismissed') or ${t.findings} is not null`,
    ),
  ],
)

export type FinalOrderRow = typeof citationFinalOrders.$inferSelect
