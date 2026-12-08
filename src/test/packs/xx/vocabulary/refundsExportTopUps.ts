import { sql } from 'drizzle-orm'
import type { ExportTopUp } from './exportTopUps'

export const EXPORT_TOP_UPS: ExportTopUp[] = [
  {
    table: 'town_payables',
    statement: sql`insert into town_payables (case_kind, case_id, kind, source_key, principal_cents, ledger_refundable_cents, accrual, accrues_from)
      select 'application', a.id, 'interest', 'xx.late_review', 10000, 0, '{"kind":"interest","bpsPerYear":900}'::jsonb, '2027-03-01'
      from applications a order by a.id limit 1`,
  },
  {
    table: 'refund_settlements',
    statement: sql`insert into refund_settlements (case_kind, case_id, refund_key, settled_on, reduced_cents, payable_cents, payable_id)
      select p.case_kind, p.case_id, 'xx.late_review', '2027-02-18', 0, 10000, p.id
      from town_payables p order by p.id limit 1`,
  },
  {
    table: 'town_payable_payouts',
    statement: sql`insert into town_payable_payouts (payable_id, paid_on, cents, payee_name, method, reference, recorded_by)
      select p.id, '2027-06-01', 10227, 'Pat Applicant', 'check', 'Check 2207', u.id
      from town_payables p cross join users u order by p.id, u.email limit 1`,
  },
]
