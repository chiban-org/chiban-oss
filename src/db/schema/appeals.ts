import { date, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { applications } from './projects'

export const appeals = pgTable(
  'appeals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id),
    kind: text('kind', { enum: ['appeal_of_issuance'] }),
    filedOn: date('filed_on', { mode: 'string' }).notNull(),
    appellantName: text('appellant_name'),
    resolvedOn: date('resolved_on', { mode: 'string' }),
    outcome: text('outcome', { enum: ['permit_upheld', 'permit_revoked'] }),
    recordedBy: uuid('recorded_by'),
    resolvedBy: uuid('resolved_by'),
    lifecycleKey: text('lifecycle_key'),
    lifecycleVersion: integer('lifecycle_version'),
    state: text('state'),
    stateCategory: text('state_category', { enum: STATE_CATEGORIES }),
    routeKey: text('route_key'),
    rowVersion: integer('row_version').notNull().default(0),
  },
  (t) => [index('appeals_application_idx').on(t.applicationId)],
)
