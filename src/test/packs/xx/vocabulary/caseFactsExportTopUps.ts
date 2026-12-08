import { sql } from 'drizzle-orm'
import type { ExportTopUp } from './exportTopUps'

export const EXPORT_TOP_UPS: ExportTopUp[] = [
  {
    table: 'case_participants',
    statement: sql`insert into case_participants (case_kind, case_id, name, address, mode, source, source_transition_id, participated_on)
      select 'application', a.id, 'Casey Lund', '4 Elm Street', 'written', 'comment_period', null, '2027-02-03'
      from applications a order by a.id limit 1`,
  },
  {
    table: 'requester_limits',
    statement: sql`insert into requester_limits (requester_key, max_open, ordered_on, expires_on, court, docket, document_id, recorded_by)
      values ('pat@example.test', 2, '2027-01-04', '2027-03-31', 'Vellmora Superior Court', 'VSC-27-0012', null, null)`,
  },
]
