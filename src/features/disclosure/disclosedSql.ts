import { type SQL, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { caseDisclosures } from '@/db/schema'
import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { DisclosureSource } from './store'

function liveDisclosedSql(kind: CaseKind, idColumn: AnyPgColumn, source: DisclosureSource): SQL {
  return sql`(select ${caseDisclosures.disclosed} from ${caseDisclosures} where ${caseDisclosures.caseKind} = ${kind} and ${caseDisclosures.caseId} = ${idColumn} and ${caseDisclosures.source} = ${source} and ${caseDisclosures.supersededAt} is null)`
}

export function disclosedSql(kind: CaseKind, idColumn: AnyPgColumn): SQL {
  return sql`coalesce(${liveDisclosedSql(kind, idColumn, 'override')}, ${liveDisclosedSql(kind, idColumn, 'rule')}, false)`
}
