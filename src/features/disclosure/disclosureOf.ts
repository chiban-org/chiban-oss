import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'

export interface Disclosure {
  disclosable: boolean
  source: 'override' | 'rule' | 'none'
  ground: string | null
  citation: DisclosureRule['citation'] | null
}

export function disclosureOf(
  _db: DbOrTx,
  _ref: CaseRef,
  signal: AbortSignal,
): Promise<Disclosure> {
  signal.throwIfAborted()
  return Promise.resolve({ disclosable: false, source: 'none', ground: null, citation: null })
}
