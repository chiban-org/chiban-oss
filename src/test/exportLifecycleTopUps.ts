import { sql } from 'drizzle-orm'

export const LIFECYCLE_TOP_UPS: { table: string; statement: ReturnType<typeof sql> }[] = [
  {
    table: 'case_transitions',
    statement: sql`insert into case_transitions (case_kind, case_id, lifecycle_key, lifecycle_version, transition_key, from_state, to_state, step_type, payload, decided_by, recorded_by, effective_on, recorded_at)
      select 'application', a.id, 'xx.review_process', 1, 'take_up', 'lodged', 'before_land_board', 'staff_action', '{}'::jsonb, jsonb_build_object('kind', 'person', 'userId', a.created_by), a.created_by, '2027-01-15', '2027-01-15T16:00:00Z'
      from applications a order by a.id limit 1`,
  },
  {
    table: 'case_events',
    statement: sql`insert into case_events (case_kind, case_id, event_key, effective_on, source, recorded_at)
      select 'application', a.id, 'received', '2027-01-15', 'reserved', '2027-01-15T16:00:00Z'
      from applications a order by a.id limit 1`,
  },
]
