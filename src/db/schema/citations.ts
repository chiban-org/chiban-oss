import { sql } from 'drizzle-orm'
import { check, date, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'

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
      sql`(${t.fineCents} > 0 and ${t.uncontestedFineCents} is null and ${t.contestedMaxCents} is null) or (${t.fineCents} is null and ${t.uncontestedFineCents} > 0 and ${t.contestedMaxCents} > ${t.uncontestedFineCents})`,
    ),
    check(
      'citation_fine_schedule_dates',
      sql`${t.effectiveTo} is null or ${t.effectiveTo} > ${t.effectiveFrom}`,
    ),
  ],
)

export type FineEntryRow = typeof citationFineSchedule.$inferSelect
