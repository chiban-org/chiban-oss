import { integer, text, uuid } from 'drizzle-orm/pg-core'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { caseTransitions } from './lifecycle'

export function caseLifecycleColumns() {
  return {
    state: text('state').notNull(),
    stateCategory: text('state_category', { enum: STATE_CATEGORIES }).notNull(),
    lifecycleKey: text('lifecycle_key'),
    lifecycleVersion: integer('lifecycle_version'),
  }
}

export function caseTransitionColumn() {
  return uuid('case_transition_id').references(() => caseTransitions.id)
}
