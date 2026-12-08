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
    table: 'notice_set_members',
    statement: sql`insert into notice_set_members (notice_set_id, application_id)
      select ns.id, a.id from notice_sets ns cross join applications a order by ns.id, a.id limit 1`,
  },
  {
    table: 'project_cases',
    statement: sql`insert into project_cases (project_id, lifecycle_key, lifecycle_version, state, state_category, created_on)
      select p.id, 'xx.project', 1, 'open', 'open', '2027-01-15' from projects p order by p.id limit 1`,
  },
  {
    table: 'town_cases',
    statement: sql`insert into town_cases (number, subject, filed_on, lifecycle_key, lifecycle_version, state, state_category, created_by)
      select 'TC-2027-0001', 'Curative amendment petition', '2027-01-16', 'xx.town_smoke', 1, 'opened', 'intake', u.id
      from users u order by u.email limit 1`,
  },
  {
    table: 'vesting_records',
    statement: sql`insert into vesting_records (case_kind, case_id, vesting_kind, fixed_on, fixed_by_event_id, source_link_id, parcel_id)
      select 'application', a.id, 'xx.permit_vesting', '2027-01-15', (select id from case_events order by seq limit 1), (select id from case_links order by id limit 1), p.parcel_id
      from applications a join projects p on p.id = a.project_id order by a.id limit 1`,
  },
  {
    table: 'slot_bindings',
    statement: sql`insert into slot_bindings (slot_key, case_kind, case_id, source, board_id, bound_on, bound_by_transition_id, recorded_by)
      select 'xx.hearing_authority', 'application', a.id, 'town', (select id from boards order by id limit 1), '2027-01-15', (select id from case_transitions order by seq limit 1), a.created_by
      from applications a order by a.id limit 1`,
  },
  {
    table: 'parcel_areas',
    statement: sql`insert into parcel_areas (parcel_id, area_kind, valid_from)
      select id, 'xx.city', '2027-01-01' from parcels order by id limit 1`,
  },
  {
    table: 'case_disqualifications',
    statement: sql`insert into case_disqualifications (case_kind, case_id, user_id, ground, kind, recorded_by, recorded_on)
      select 'application', a.id, a.created_by, 'Owns an abutting lot', 'recused', a.created_by, '2027-01-22'
      from applications a order by a.id limit 1`,
  },
  {
    table: 'case_disclosures',
    statement: sql`insert into case_disclosures (case_kind, case_id, source, disclosed, ground, decided_by, decided_on)
      select 'enforcement_case', c.id, 'override', true, 'Board vote', u.id, '2027-01-22'
      from enforcement_cases c cross join users u order by c.id, u.email limit 1`,
  },
  {
    table: 'recorded_instruments',
    statement: sql`insert into recorded_instruments (instrument_kind, recorded_on, amount_cents, book, page, lifecycle_key, lifecycle_version, state, state_category)
      values ('lien', '2027-01-22', 25000, '4410', '17', 'xx.instrument', 1, 'recorded', 'open')`,
  },
  {
    table: 'lifecycle_transitions_applied',
    statement: sql`insert into lifecycle_transitions_applied (id, applied_by, affected) values ('L-EXPORT', 'coverage', 1)`,
  },
]
