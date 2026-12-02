import { sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { seedDemo } from '@/features/demo/seedDemo'
import { demoSeedDeps } from '@/test/demoSeedDeps'

const TOP_UPS: { table: string; statement: ReturnType<typeof sql> }[] = [
  {
    table: 'determination_answers',
    statement: sql`insert into determination_answers (application_id, determination_key, answer, supplier_key, determined_by, determined_on)
      select a.id, 'me.source_water', 'within', 'lakeside_water', u.id, '2027-03-24'
      from applications a cross join (select id from users order by email limit 1) u
      order by a.id limit 1`,
  },
  {
    table: 'application_municipalities',
    statement: sql`insert into application_municipalities (application_id, municipality_key, relation)
      select id, 'pine_river', 'abutting' from applications order by id limit 1`,
  },
  {
    table: 'account_profiles',
    statement: sql`insert into account_profiles (user_id, phone, mailing_address)
      select id, '603-555-0142', '12 Mill Road' from users where kind = 'public' order by email limit 1`,
  },
  {
    table: 'contractor_profiles',
    statement: sql`insert into contractor_profiles (user_id, company_name, trades, licenses)
      select id, 'Coverage Electric', array['electrical'], '[{"trade":"electrical","number":"EL-1"}]'::jsonb
      from users where kind = 'public' order by email limit 1`,
  },
  {
    table: 'peril_certifications',
    statement: sql`insert into peril_certifications (appeal_id, certified_on, certified_by, categories, statement)
      select id, filed_on, gen_random_uuid(), array['safety'], 'Coverage row' from enforcement_appeals limit 1`,
  },
  {
    table: 'restraining_orders',
    statement: sql`insert into restraining_orders (appeal_id, issued_by, issued_on, document_id)
      select a.id, 'appeals', a.filed_on, (select id from documents limit 1) from enforcement_appeals a limit 1`,
  },
  {
    table: 'anonymous_intake_verifications',
    statement: sql`insert into anonymous_intake_verifications (app_version, caddyfile_sha256, passed, findings)
      values ('0.0.0', repeat('c', 64), true, '[]'::jsonb)`,
  },
  {
    table: 'application_conditions',
    statement: sql`insert into application_conditions (application_id, code, text_snapshot, blocks_issuance, changed_by)
      select id, 'C-EXPORT', 'Condition kept for export coverage', false, gen_random_uuid() from applications limit 1`,
  },
  {
    table: 'application_document_items',
    statement: sql`insert into application_document_items (application_id, item_key, accepted_reason, accepted_by, accepted_at)
      select id, 'export_coverage', 'Accepted for export coverage', gen_random_uuid(), now() from applications limit 1`,
  },
  {
    table: 'application_notes',
    statement: sql`insert into application_notes (application_id, body, author_id)
      select id, 'Note kept for export coverage', gen_random_uuid() from applications limit 1`,
  },
  {
    table: 'gate_overrides',
    statement: sql`insert into gate_overrides (application_id, gate_key, kind, reason, created_by)
      select id, 'export.coverage', 'administrative_override', 'Coverage row', gen_random_uuid() from applications limit 1`,
  },
  {
    table: 'license_checks',
    statement: sql`insert into license_checks (application_id, license_number, license_type, result, lookup_url, checked_by)
      select id, 'EL-1', 'electrician', 'active', 'https://example.test/lookup', gen_random_uuid() from applications limit 1`,
  },
  {
    table: 'record_events',
    statement: sql`insert into record_events (project_id, kind, occurred_on, recorded_by_kind)
      select id, 'application_withdrawn', '2027-02-01', 'system' from projects limit 1`,
  },
  {
    table: 'remediation_tasks',
    statement: sql`insert into remediation_tasks (application_id, kind, description, transition_id)
      select id, 'review', 'Coverage row', 'T-EXPORT' from applications limit 1`,
  },
  {
    table: 'rule_transitions_applied',
    statement: sql`insert into rule_transitions_applied (id, applied_by, affected) values ('T-EXPORT', 'coverage', 1)`,
  },
  {
    table: 'calendar_accounts',
    statement: sql`insert into calendar_accounts (kind, tenant_id, client_id, client_secret_enc, created_by)
      values ('graph', 'tenant', 'client', 'v1:coverage', gen_random_uuid())`,
  },
  {
    table: 'parcel_record_carry_forwards',
    statement: sql`insert into parcel_record_carry_forwards (link_id, to_parcel_id, created_by)
      select l.id, (select id from parcels where id <> l.parcel_id limit 1), gen_random_uuid()
      from parcel_record_links l where l.parcel_id is not null limit 1`,
  },
  {
    table: 'board_packet_access',
    statement: sql`insert into board_packet_access (link_id) select id from board_packet_links limit 1`,
  },
  {
    table: 'board_packet_members',
    statement: sql`insert into board_packet_members (packet_id, user_id, sent_at, last_sent_at)
      select (select id from board_packets limit 1), id, now(), now() from users limit 1`,
  },
  {
    table: 'appeal_nodes',
    statement: sql`insert into appeal_nodes (kind, application_id, occurred_on, created_by)
      select 'administrative_decision', id, '2027-03-01', gen_random_uuid() from applications limit 1`,
  },
  {
    table: 'decision_deliveries',
    statement: sql`insert into decision_deliveries (application_id, appeal_node_id, recipient_role, recipient_name)
      select a.id, (select id from appeal_nodes limit 1), 'applicant', 'Export Coverage' from applications a limit 1`,
  },
  {
    table: 'decision_recordings',
    statement: sql`insert into decision_recordings (decision_id, registry, book, page, recorded_on, certificate_document_id, recorded_by)
      select b.id, 'Export Registry', '1', '1', '2027-03-20', (select id from documents limit 1), gen_random_uuid() from board_decisions b limit 1`,
  },
  {
    table: 'cure_notices',
    statement: sql`insert into cure_notices (case_id, finding_ids, recipient_role, recipient_name, mailing_address, sent_on, cure_due, sent_by)
      select c.id, '{}'::uuid[], 'owner', 'Export Coverage', '1 Coverage Road', '2027-03-20', '{"due":"2027-03-30"}'::jsonb, gen_random_uuid() from enforcement_cases c limit 1`,
  },
  {
    table: 'development_holds',
    statement: sql`insert into development_holds (parcel_id, case_id, placed_on, placed_by)
      select (select id from parcels limit 1), c.id, '2027-03-21', gen_random_uuid() from enforcement_cases c limit 1`,
  },
  {
    table: 'hold_permit_actions',
    statement: sql`insert into hold_permit_actions (hold_id, application_id, action, acted_on, acted_by)
      select h.id, (select id from applications limit 1), 'suspended', '2027-03-22', gen_random_uuid() from development_holds h limit 1`,
  },
  {
    table: 'enforcement_civil_actions',
    statement: sql`insert into enforcement_civil_actions (case_id, filed_on, court, recorded_by)
      select c.id, '2027-03-21', 'Export Coverage Court', gen_random_uuid() from enforcement_cases c limit 1`,
  },
  {
    table: 'decision_notices',
    statement: sql`insert into decision_notices (application_id, document_id, mailed_on, recorded_by)
      select a.id, (select id from documents limit 1), '2027-03-20', gen_random_uuid() from applications a limit 1`,
  },
  {
    table: 'incomplete_notices',
    statement: sql`insert into incomplete_notices (application_id, sent_on, reason, created_by)
      select id, '2027-03-19', 'Coverage reason', gen_random_uuid() from applications limit 1`,
  },
  {
    table: 'operation_of_law_outcomes',
    statement: sql`insert into operation_of_law_outcomes (application_id, rule_key, rule_version, trigger, result, due_on, fired_on)
      select id, 'export.coverage', 1, 'automatic', 'refused', '2027-03-20', '2027-03-21' from applications limit 1`,
  },
  {
    table: 'trc_routings',
    statement: sql`insert into trc_routings (application_id, department_key, assignment_id, comment_due)
      select application_id, 'fire', id, '2027-04-07' from review_assignments limit 1`,
  },
  {
    table: 'board_memberships',
    statement: sql`insert into board_memberships (user_id, board_id, title, term_start, created_by)
      select u.id, (select id from boards where kind = 'zba'), 'member', '2027-01-01', u.id from users u limit 1`,
  },
  {
    table: 'notice_sets',
    statement: sql`insert into notice_sets (subject_kind, subject_id, application_id, anchor_date)
      select 'hearing', gen_random_uuid(), id, '2027-04-14' from applications limit 1`,
  },
  {
    table: 'notice_items',
    statement: sql`insert into notice_items (set_id, requirement_key, requirement_version, source, channel, recipient_name, due_on, counting_method)
      select id, 'nh.pb.notice_req.mail', 1, 'pack_rule', 'verified_mail', 'Coverage Recipient', '2027-04-04', 'Coverage row' from notice_sets limit 1`,
  },
  {
    table: 'notice_proofs',
    statement: sql`insert into notice_proofs (item_id, method, effective_on, document_id, recorded_by)
      select i.id, 'certificate_of_mailing', '2027-04-01', gen_random_uuid(), gen_random_uuid()
      from notice_items i, generate_series(1, 2) limit 2`,
  },
  {
    table: 'notice_proof_supersessions',
    statement: sql`insert into notice_proof_supersessions (proof_id, superseded_by_proof_id)
      select a.id, b.id from notice_proofs a, notice_proofs b where a.id < b.id limit 1`,
  },
  {
    table: 'hearings',
    statement: sql`insert into hearings (application_id, meeting_id, kind, notice_set_id, created_by)
      select s.application_id, m.id, 'public_hearing', s.id, gen_random_uuid()
      from notice_sets s, board_meetings m where s.application_id is not null limit 1`,
  },
  {
    table: 'agendas',
    statement: sql`insert into agendas (meeting_id) select meeting_id from hearings limit 1`,
  },
  {
    table: 'agenda_items',
    statement: sql`insert into agenda_items (meeting_id, position, kind, hearing_id, title)
      select meeting_id, 0, 'hearing', id, 'Coverage item' from hearings limit 1`,
  },
  {
    table: 'meeting_minutes',
    statement: sql`insert into meeting_minutes (meeting_id, document_id, status, recorded_by)
      select meeting_id, (select id from documents limit 1), 'draft', gen_random_uuid()
      from hearings limit 1`,
  },
  {
    table: 'board_decisions',
    statement: sql`insert into board_decisions (application_id, hearing_id, meeting_id, voted_on, outcome, motion, votes, findings, conditions, recorded_by)
      select application_id, id, meeting_id, '2027-04-15', 'approved', 'Coverage motion',
        '{"for":1,"against":0,"abstain":0,"members":[{"name":"Coverage Member","vote":"for"}]}'::jsonb,
        'Coverage findings', '[]'::jsonb, gen_random_uuid() from hearings limit 1`,
  },
  {
    table: 'letter_mailings',
    statement: sql`insert into letter_mailings (application_id, decision_id, party_id, document_id)
      select d.application_id, d.id, pp.id, (select id from documents limit 1)
      from board_decisions d join applications a on a.id = d.application_id
      join project_parties pp on pp.project_id = a.project_id limit 1`,
  },
  {
    table: 'rtk_release_links',
    statement: sql`insert into rtk_release_links (release_id, token_hash, expires_at, sent_to, created_by)
      select id, repeat('d', 43), now(), 'requester@example.test', released_by from rtk_releases limit 1`,
  },
  {
    table: 'rtk_letter_deliveries',
    statement: sql`insert into rtk_letter_deliveries (request_id, document_id, outcome, created_by)
      select record_id, id, 'print', gen_random_uuid() from documents
      where record_kind = 'rtk_request' limit 1`,
  },
  {
    table: 'counter_intakes',
    statement: sql`insert into counter_intakes (application_id, applicant_party_id, taken_by)
      select a.id, pp.id, a.created_by from applications a
      join project_parties pp on pp.project_id = a.project_id limit 1`,
  },
  {
    table: 'office_closures',
    statement: sql`insert into office_closures (kind, closed_on, reason, added_on, added_by)
      select 'one_off', '2027-02-05', 'Export coverage closure', '2027-01-04', id
      from users order by email limit 1`,
  },
  {
    table: 'processor_events',
    statement: sql`insert into processor_events (processor_account_id, event_id, type, raw)
      select id, 'evt_export', 'charge.succeeded', '{}'::jsonb from processor_accounts limit 1`,
  },
  {
    table: 'map_amendment_recommendations',
    statement: sql`insert into map_amendment_recommendations (application_id, result, voted_on, recorded_by)
      select id, 'approve', '2027-03-10', created_by from applications limit 1`,
  },
  {
    table: 'legislative_transmittals',
    statement: sql`insert into legislative_transmittals (application_id, transmitted_on, recorded_by)
      select id, '2027-03-20', created_by from applications limit 1`,
  },
  {
    table: 'legislative_hearings',
    statement: sql`insert into legislative_hearings (application_id, hearing_on, status, notice_set_id, recorded_by)
      select a.id, '2027-05-06', 'scheduled', ns.id, a.created_by
      from notice_sets ns join applications a on a.id = ns.application_id limit 1`,
  },
  {
    table: 'legislative_actions',
    statement: sql`insert into legislative_actions (application_id, recommendation_id, voted_on, result, path, votes_yes, votes_no, body_size, override, tie_adoption, recorded_by)
      select r.application_id, r.id, '2027-05-20', 'adopted', 'adopted_recommendation', 5, 2, 7, false, false, r.recorded_by
      from map_amendment_recommendations r limit 1`,
  },
  {
    table: 'notice_locations',
    statement: sql`insert into notice_locations (application_id, cross_streets, recorded_by)
      select id, 'Mill Street and Ferry Road', created_by from applications limit 1`,
  },
]

async function ensureProcessorAccount(db: Db): Promise<void> {
  await db.execute(sql`insert into processor_accounts (processor, mode, account_ref, credentials_enc, webhook_secret_enc, created_by)
    select 'stripe', 'test', 'acct_export', 'v1:coverage', 'v1:coverage', gen_random_uuid()
    where not exists (select 1 from processor_accounts)`)
}

export async function topUpEmptyEntities(db: Db): Promise<void> {
  await ensureProcessorAccount(db)
  for (const top of TOP_UPS) {
    const present = await db.execute<{ n: number }>(
      sql.raw(`select count(*)::int as n from "${top.table}"`),
    )
    if ((present.rows[0]?.n ?? 0) === 0) await db.execute(top.statement)
  }
}

export async function seedExportTown(db: Db, signal: AbortSignal): Promise<void> {
  await seedDemo(db, signal, await demoSeedDeps())
  await topUpEmptyEntities(db)
}
