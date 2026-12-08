import { sql } from 'drizzle-orm'
import type { ExportTopUp } from './exportTopUps'

export const EXPORT_TOP_UPS: ExportTopUp[] = [
  {
    table: 'case_participants',
    statement: sql`insert into case_participants (case_kind, case_id, name, address, mode, source, source_transition_id, participated_on)
      select 'application', a.id, 'Casey Lund', '4 Elm Street', 'written', 'comment_period', null, '2027-02-03'
      from applications a order by a.id limit 1`,
  },
]
