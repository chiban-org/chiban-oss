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
  {
    table: 'case_links',
    statement: sql`insert into case_links (link_kind, from_kind, from_id, to_kind, to_id, target_transition_id, created_on)
      select 'xx.court_petition', 'application', a.id, 'application', a.id, (select id from case_transitions order by seq limit 1), '2027-01-20'
      from applications a order by a.id limit 1`,
  },
  {
    table: 'case_holds',
    statement: sql`insert into case_holds (case_kind, case_id, hold_kind, source_kind, source_id, placed_on, placed_by_transition_id)
      select 'application', a.id, 'xx.stay', 'application', a.id, '2027-01-21', (select id from case_transitions order by seq limit 1)
      from applications a order by a.id limit 1`,
  },
  {
    table: 'clock_pauses',
    statement: sql`insert into clock_pauses (clock_id, hold_id, paused_on)
      select c.id, h.id, '2027-01-21' from clocks c cross join case_holds h order by c.id limit 1`,
  },
  {
    table: 'case_disqualifications',
    statement: sql`insert into case_disqualifications (case_kind, case_id, user_id, ground, kind, recorded_by, recorded_on)
      select 'application', a.id, a.created_by, 'Owns an abutting lot', 'recused', a.created_by, '2027-01-22'
      from applications a order by a.id limit 1`,
  },
  {
    table: 'lifecycle_transitions_applied',
    statement: sql`insert into lifecycle_transitions_applied (id, applied_by, affected) values ('L-EXPORT', 'coverage', 1)`,
  },
]
