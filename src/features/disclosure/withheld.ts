import { type SQL, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import type { DbOrTx } from '@/db/client'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { disclosedSql } from './disclosedSql'
import { disclosureRuleOf } from './rules'
import { liveDisclosure } from './store'

export function withheldByDeclaredRuleSql(kind: CaseKind, idColumn: AnyPgColumn): SQL {
  if (disclosureRuleOf(loadPack(), kind) === null) return sql`false`
  return sql`not ${disclosedSql(kind, idColumn)}`
}

export async function withheldByDeclaredRule(db: DbOrTx, ref: CaseRef): Promise<boolean> {
  if (disclosureRuleOf(loadPack(), ref.kind) === null) return false
  const override = await liveDisclosure(db, ref, 'override')
  if (override !== null) return !override.disclosed
  return !((await liveDisclosure(db, ref, 'rule'))?.disclosed ?? false)
}
