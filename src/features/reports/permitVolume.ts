import { sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { DISCARDED_DRAFT_STATE } from '@/features/lifecycle/caseRef'
import { enteredCurrentState } from '@/features/lifecycle/versions/enteredStateSql'
import { enteredByClause } from '@/features/queue/enteredBySql'
import { checkRange, type RangeError, type ReportRange } from '@/features/reports/range'
import { type FieldSums, fieldSums, loadReportFields } from '@/features/reports/reportFields'
import { getTownSettings } from '@/features/town/settings'
import { err, ok, type Result } from '@/types/result'

export interface PermitVolumeRow {
  month: string
  type: string
  received: number
  issued: number
  closed: number
  denied: number
  withdrawn: number
  fields: FieldSums
}

interface CountRow extends Record<string, unknown> {
  month: string
  type: string
  measure: string
  n: number
}

export async function permitVolumeReport(
  db: DbOrTx,
  actor: Actor,
  range: ReportRange,
  signal: AbortSignal,
): Promise<Result<PermitVolumeRow[], 'forbidden' | RangeError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'report.view', signal)
  if (!allowed.ok) return err('forbidden')
  const checked = checkRange(range)
  if (!checked.ok) return err(checked.error)
  const town = await getTownSettings(db, signal)
  const zone = town.ok ? town.value.timeZone : 'UTC'
  const counts = await db.execute<CountRow>(sql`
    select to_char(received_date, 'YYYY-MM') as month, application_type_key as type,
      'received' as measure, count(*)::int as n
      from applications where received_date between ${range.from}::date and ${range.to}::date
      group by 1, 2
    union all
    select to_char(issued_on, 'YYYY-MM'), application_type_key, 'issued', count(*)::int
      from applications where issued_on between ${range.from}::date and ${range.to}::date
      group by 1, 2
    union all
    select to_char((l.at at time zone ${zone})::date, 'YYYY-MM'), a.application_type_key,
      'withdrawn', count(*)::int
      from audit_log l join applications a on a.id::text = l.entity_id
      where l.action = 'application.transition' and l.entity_type = 'application'
        and l.after ->> 'transitionKey' is null
        and l.after ->> 'state' = ${DISCARDED_DRAFT_STATE}
        and (l.at at time zone ${zone})::date between ${range.from}::date and ${range.to}::date
      group by 1, 2
    union all
    select to_char(t.effective_on, 'YYYY-MM'), ${applications.applicationTypeKey},
      case ${applications.stateCategory} when 'closed_approved' then 'closed'
        when 'closed_denied' then 'denied' else 'withdrawn' end,
      count(*)::int
      from ${applications}
      join lateral (
        select ct.effective_on from case_transitions ct
        where ct.case_kind = 'application' and ct.case_id = ${applications.id}
          and ${enteredCurrentState(sql`ct`, applications)}
          and ct.superseded_by is null and ct.superseded_at is null
        order by ct.seq desc limit 1) t on true
      where (${applications.stateCategory} in ('closed_approved', 'closed_denied')
          or (${applications.stateCategory} = 'closed_other' and not ${enteredByClause('expire')}))
        and t.effective_on between ${range.from}::date and ${range.to}::date
      group by 1, 2, 3`)
  const sums = await fieldSums(
    db,
    await loadReportFields(db, signal),
    { range, dateColumn: 'received_date', byMonth: true },
    signal,
  )
  const rows = new Map<string, PermitVolumeRow>()
  for (const c of counts.rows) {
    const key = `${c.month}|${c.type}`
    const row = rows.get(key) ?? {
      month: c.month,
      type: c.type,
      received: 0,
      issued: 0,
      closed: 0,
      denied: 0,
      withdrawn: 0,
      fields: sums.get(key) ?? {},
    }
    if (c.measure === 'received') row.received += c.n
    else if (c.measure === 'issued') row.issued += c.n
    else if (c.measure === 'closed') row.closed += c.n
    else if (c.measure === 'denied') row.denied += c.n
    else if (c.measure === 'withdrawn') row.withdrawn += c.n
    rows.set(key, row)
  }
  return ok(
    [...rows.values()].sort(
      (a, b) => a.month.localeCompare(b.month) || a.type.localeCompare(b.type),
    ),
  )
}
