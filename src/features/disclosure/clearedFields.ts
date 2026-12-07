import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'

export const DISCLOSURE_AUDIENCES = ['public', 'records_request'] as const

export type DisclosureAudience = (typeof DISCLOSURE_AUDIENCES)[number]

export async function clearedFieldsOf(
  db: DbOrTx,
  ref: CaseRef,
  audience: DisclosureAudience,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  return (await CASE_KIND_HOOKS[ref.kind]?.clearedFields?.(db, ref, audience, signal)) ?? {}
}
