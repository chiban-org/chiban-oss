import { sql } from 'drizzle-orm'
import type { ExportTopUp } from './exportTopUps'

export const EXPORT_TOP_UPS: ExportTopUp[] = [
  {
    table: 'performance_guarantees',
    statement: sql`insert into performance_guarantees (case_kind, case_id, kind, amount_cents, held_cents, posted_on, posted_by_transition_id)
      select t.case_kind, t.case_id, 'bond', 500000, 300000, '2027-03-01', t.id
      from case_transitions t order by t.seq limit 1`,
  },
]
