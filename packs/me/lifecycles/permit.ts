import { ME_URLS } from '@packs/me/rules/urls'
import type { Lifecycle } from '@/features/packs/schema'
import { type LifecycleCitation, ME_CORE_STATES, meCoreTail, meStaffIntake } from './shared'

export const ME_PERMIT_KEY = 'me.permit'

const PERMIT_CITATION: LifecycleCitation = {
  label: '30-A MRSA §4452',
  url: ME_URLS.title30Asec4452,
}

export const ME_PERMIT_LIFECYCLE: Lifecycle = {
  key: ME_PERMIT_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: ME_CORE_STATES,
  transitions: [...meStaffIntake(PERMIT_CITATION, true), ...meCoreTail(PERMIT_CITATION)],
}
