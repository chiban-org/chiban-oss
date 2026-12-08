import { sql } from 'drizzle-orm'
import type { ExportTopUp } from './exportTopUps'

export const EXPORT_TOP_UPS: ExportTopUp[] = [
  {
    table: 'registered_parties',
    statement: sql`insert into registered_parties (party_kind, name, credential, credential_expires_on, registered_on, recorded_by)
      select 'xx.private_provider', 'Ridgeline Plan Review', 'PR-0042', '2027-06-30', '2026-10-01', u.id
      from users u order by u.email limit 1`,
  },
  {
    table: 'case_subject_parties',
    statement: sql`insert into case_subject_parties (case_kind, case_id, party_id, role, linked_by)
      select 'application', a.id, p.id, 'xx.reviewing_provider', a.created_by
      from applications a cross join registered_parties p order by a.id, p.id limit 1`,
  },
]
