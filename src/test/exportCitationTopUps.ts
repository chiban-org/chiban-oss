import { sql } from 'drizzle-orm'

export const CITATION_TOP_UPS: { table: string; statement: ReturnType<typeof sql> }[] = [
  {
    table: 'citation_fine_schedule',
    statement: sql`insert into citation_fine_schedule (offer_key, ordinance_section, label, fine_cents, effective_from, civil_offense_confirmed_by, civil_offense_confirmed_at, created_by)
      values ('coverage', 'Coverage Ordinance 1', 'Coverage fine', 10000, '2027-01-01', gen_random_uuid(), now(), gen_random_uuid())`,
  },
  {
    table: 'citations',
    statement: sql`insert into citations (case_id, finding_id, fine_entry_id, number, rule_key, rule_version, issued_on, issued_at_minute, violator_name, violator_address, offense_on, offense_at_minute, facts, ordinance_section, fine_label, fine_cents, officer_id, officer_name, service_method, delivered_to_official_name, delivered_to_official_on, state, state_category)
      select f.case_id, f.id, (select id from citation_fine_schedule limit 1), 'CT-2027-9999', 'coverage.citation', 1,
        '2027-03-05', 600, 'Coverage Person', '1 Coverage Way', '2027-03-04', 540, 'Coverage facts',
        'Coverage Ordinance 1', 'Coverage fine', 10000, gen_random_uuid(), 'Coverage Officer', 'personal',
        'Coverage Clerk', '2027-03-05',
        'issued', 'open'
      from violation_findings f limit 1`,
  },
  {
    table: 'citation_hearings',
    statement: sql`insert into citation_hearings (citation_id, meeting_id, status, notice_due, scheduled_by)
      select c.id, (select id from board_meetings limit 1), 'held', '{"ruleKey":"coverage.notice","due":"2027-04-06"}'::jsonb, gen_random_uuid()
      from citations c limit 1`,
  },
  {
    table: 'citation_final_orders',
    statement: sql`insert into citation_final_orders (citation_id, hearing_id, kind, entered_on, findings, fine_cents, appeal_waived, appeal_due, entered_by)
      select citation_id, id, 'hearing_upheld', '2027-04-13', 'Coverage findings', 10000, false,
        '{"ruleKey":"coverage.appeal","due":"2027-05-13"}'::jsonb, gen_random_uuid()
      from citation_hearings limit 1`,
  },
  {
    table: 'held_complaints',
    statement: sql`insert into held_complaints (number, channel, received_on, location_text, parcel_id, area_key, description, photo_sha256s, case_id, opened_on)
      select 'CP-2027-9999', 'public_named', '2027-03-01', '1 Coverage Way', c.parcel_id, 'coverage.area', 'Coverage complaint',
        array[(select sha256 from files order by sha256 limit 1)], c.id, '2027-03-02'
      from enforcement_cases c where c.parcel_id is not null order by c.id limit 1`,
  },
]
