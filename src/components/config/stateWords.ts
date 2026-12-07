import type { Lifecycle } from '@/features/packs/schema/lifecycle'

const STAGE_WORDS: ReadonlyMap<string, string> = new Map([
  ['draft', 'Draft'],
  ['submitted', 'Submitted'],
  ['under_review', 'Under review'],
  ['decided', 'Decided'],
  ['issued', 'Issued'],
  ['closed', 'Closed'],
  ['denied', 'Denied'],
  ['withdrawn', 'Withdrawn'],
  ['expired', 'Expired'],
  ['suspended', 'Suspended'],
])

export function stateWord(key: string, lifecycle: Lifecycle | null = null): string {
  return lifecycle?.states.find((s) => s.key === key)?.label ?? STAGE_WORDS.get(key) ?? key
}
