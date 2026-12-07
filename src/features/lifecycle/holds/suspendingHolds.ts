import { type SQL, sql } from 'drizzle-orm'
import { applications, caseHolds } from '@/db/schema'
import type { Pack } from '@/features/packs/loadPack'

export function suspendingHoldKinds(pack: Pick<Pack, 'roles'>): readonly string[] {
  const { appealSuspension, enforcementSuspension } = pack.roles.holds
  return [appealSuspension, enforcementSuspension].filter((k): k is string => k !== null)
}

export function suspendedCaseSql(pack: Pick<Pack, 'roles'>): SQL {
  const kinds = suspendingHoldKinds(pack)
  if (kinds.length === 0) return sql`false`
  return sql`exists (select 1 from ${caseHolds} where ${caseHolds.caseKind} = 'application' and ${caseHolds.caseId} = ${applications.id} and ${caseHolds.releasedOn} is null and ${caseHolds.holdKind} in (${sql.join(
    kinds.map((k) => sql`${k}`),
    sql`, `,
  )}))`
}
