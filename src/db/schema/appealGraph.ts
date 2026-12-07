import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { appeals } from './appeals'
import { boardDecisions } from './decisions'
import { documents } from './documents'
import { caseTransitions } from './lifecycle'
import { applications } from './projects'

export const appealNodes = pgTable(
  'appeal_nodes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind', {
      enum: [
        'administrative_decision',
        'appeals_decision',
        'planning_decision',
        'legislative_decision',
        'board_appeal',
        'rehearing_motion',
        'rehearing_outcome',
        'court_petition',
      ],
    }).notNull(),
    applicationId: uuid('application_id').references(() => applications.id),
    decisionId: uuid('decision_id').references(() => boardDecisions.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => appealNodes.id),
    linkedPlanningNodeId: uuid('linked_pb_node_id'),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    outcome: text('outcome'),
    status: text('status', { enum: ['open', 'resolved', 'withdrawn', 'stayed'] })
      .notNull()
      .default('open'),
    untimely: boolean('untimely').notNull().default(false),
    ruledOn: date('ruled_on', { mode: 'string' }),
    rulingDocumentId: uuid('ruling_document_id').references(() => documents.id),
    caseTransitionId: uuid('case_transition_id').references(() => caseTransitions.id),
    supersededAt: timestamp('superseded_at', { withTimezone: true }),
    appealId: uuid('appeal_id').references(() => appeals.id),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('appeal_nodes_application_idx').on(t.applicationId),
    index('appeal_nodes_parent_idx').on(t.parentId),
  ],
)
