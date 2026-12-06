import { ME_URLS, TOWN_RULE } from '@packs/me/rules/urls'
import type { Lifecycle } from '@/features/packs/schema'
import { type LifecycleCitation, ME_CORE_STATES, meCoreTail, meStaffIntake } from './shared'

export const ME_PERMIT_KEY = 'me.permit'
export const ME_PLUMBING_PERMIT_KEY = 'me.plumbing_permit'

const PLUMBING_CITATION: LifecycleCitation = {
  label: '30-A MRSA §4215',
  url: ME_URLS.title30Asec4215,
}

function permitLifecycle(key: string, decisionCitation: LifecycleCitation): Lifecycle {
  return {
    key,
    version: 1,
    caseKind: 'application',
    initial: 'submitted',
    states: ME_CORE_STATES,
    transitions: [...meStaffIntake(decisionCitation, true), ...meCoreTail(TOWN_RULE)],
  }
}

export const ME_PERMIT_LIFECYCLE: Lifecycle = permitLifecycle(ME_PERMIT_KEY, TOWN_RULE)

export const ME_PLUMBING_PERMIT_LIFECYCLE: Lifecycle = permitLifecycle(
  ME_PLUMBING_PERMIT_KEY,
  PLUMBING_CITATION,
)
