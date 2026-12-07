import { date, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { boards } from './boards'
import { caseTransitions } from './lifecycle'

export const SLOT_BINDING_SOURCES = ['town', 'party_election', 'agreement'] as const

export const slotBindings = pgTable(
  'slot_bindings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slotKey: text('slot_key').notNull(),
    areaKey: text('area_key'),
    caseKind: text('case_kind', { enum: CASE_KINDS }),
    caseId: uuid('case_id'),
    source: text('source', { enum: SLOT_BINDING_SOURCES }).notNull(),
    boardId: uuid('board_id').references(() => boards.id),
    party: jsonb('party').$type<{
      name: string
      license: string
      licensedThrough: string
      email: string
    }>(),
    legalEffect: text('legal_effect'),
    bylaw: jsonb('bylaw').$type<{ title: string; adoptedOn: string }>(),
    boundOn: date('bound_on', { mode: 'string' }).notNull(),
    endedOn: date('ended_on', { mode: 'string' }),
    boundByTransitionId: uuid('bound_by_transition_id').references(() => caseTransitions.id),
    recordedBy: uuid('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('slot_bindings_case_slot_idx').on(t.caseKind, t.caseId, t.slotKey)],
)
