import { sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'

export interface RefundPayableTotals {
  paidOutCents: number
  unpaidCents: number
}

interface TotalsRow extends Record<string, unknown> {
  paid_out: number
  unpaid: number
}

export async function refundPayableTotals(
  tx: Tx,
  ref: CaseRef,
  ruleKeys: readonly string[],
): Promise<RefundPayableTotals> {
  if (ruleKeys.length === 0) return { paidOutCents: 0, unpaidCents: 0 }
  const result = await tx.execute<TotalsRow>(sql`
    select
      coalesce(sum(coalesce(o.paid, 0)), 0)::int as paid_out,
      coalesce(sum(case when p.closed_on is null
        then greatest(p.ledger_refundable_cents - coalesce(o.paid, 0), 0) else 0 end), 0)::int
        as unpaid
    from town_payables p
    left join (
      select payable_id, sum(cents) as paid from town_payable_payouts
      where status = 'paid' group by payable_id
    ) o on o.payable_id = p.id
    where p.case_kind = ${ref.kind} and p.case_id = ${ref.id} and p.kind = 'refund'
      and p.source_key in (${sql.join(
        ruleKeys.map((k) => sql`${k}`),
        sql`, `,
      )})
  `)
  const row = result.rows[0]
  return { paidOutCents: row?.paid_out ?? 0, unpaidCents: row?.unpaid ?? 0 }
}
