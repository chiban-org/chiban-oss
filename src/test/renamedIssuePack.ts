import type { AppealRoute, Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_ISSUANCE_HOLD } from './packs/xx/issuanceAppealHold'
import { XX_PERMIT_KEY } from './packs/xx/permitLifecycle'

export const RENAMED_ISSUE = 'grant_permit'

const lifecycles = XX_ISSUANCE_HOLD.manifest.lifecycles ?? []

function renamedIssue(v1: Lifecycle): Lifecycle {
  return {
    ...v1,
    version: 2,
    transitions: v1.transitions.map((t) => (t.key === 'issue' ? { ...t, key: RENAMED_ISSUE } : t)),
    lifecycleTransitions: [{ fromVersion: 1, states: {} }],
  }
}

function servingBoth(route: AppealRoute): AppealRoute {
  if (!('transitions' in route.from)) return route
  if (!route.from.transitions.includes('issue')) return route
  return { ...route, from: { transitions: [...route.from.transitions, RENAMED_ISSUE] } }
}

const permitV1 = lifecycles.find((l) => l.key === XX_PERMIT_KEY)

export const XX_RENAMED_ISSUE: StatePack = {
  ...XX_ISSUANCE_HOLD,
  manifest: {
    ...XX_ISSUANCE_HOLD.manifest,
    lifecycles: permitV1 === undefined ? lifecycles : [...lifecycles, renamedIssue(permitV1)],
  },
  appealRoutes: XX_ISSUANCE_HOLD.appealRoutes.map(servingBoth),
}
