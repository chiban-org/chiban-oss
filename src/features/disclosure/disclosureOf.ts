import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import { disclosureHolds, disclosureRuleOf } from './rules'
import { liveDisclosure } from './store'

export interface Disclosure {
  disclosable: boolean
  source: 'override' | 'rule' | 'none'
  ground: string | null
  citation: DisclosureRule['citation'] | null
}

const NO_DISCLOSURE: Disclosure = {
  disclosable: false,
  source: 'none',
  ground: null,
  citation: null,
}

export async function disclosureOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<Disclosure> {
  signal.throwIfAborted()
  const override = await liveDisclosure(db, ref, 'override')
  if (override !== null) {
    return {
      disclosable: override.disclosed,
      source: 'override',
      ground: override.ground,
      citation: null,
    }
  }
  const rule = disclosureRuleOf(loadPack(), ref.kind)
  if (rule === null || (await loadCaseRow(db, ref)) === null) return NO_DISCLOSURE
  const ctx = await loadFactContext(db, ref, signal)
  return {
    disclosable: disclosureHolds(rule, ctx),
    source: 'rule',
    ground: null,
    citation: rule.citation,
  }
}
