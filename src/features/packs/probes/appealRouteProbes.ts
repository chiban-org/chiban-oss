import { routesForParent, routesServing } from '@/features/appeals/routeClassification'
import { type RouteFacts, type RouteParent, selectRoute } from '@/features/appeals/routes'
import { appealRightsFromRoutes } from '@/features/decisions/appealRights'
import { routeBody } from '@/features/enforcement/stay'
import { withPackForTest } from '@/features/packs/registry'
import type { AppealRoute } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_APPEAL_OF, XX_BOARD_APPEAL, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'
import { manifestWith } from './manifestSites'
import { type FieldProbe, probe } from './probe'

const MANIFEST = manifestWith({
  lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), XX_BOARD_APPEAL],
  linkKinds: [...(XX_LIFECYCLE.manifest.linkKinds ?? []), XX_APPEAL_OF],
})

const WINDOW_RULE = 'xx.sr.decision'

const ROUTE: AppealRoute = {
  ...XX_ROUTE,
  from: { node: 'administrative_decision' },
  when: {
    outcome: 'granted',
    linkedComponent: true,
    finalReviewBoard: 'xx.board',
    significant: true,
    originalOutcome: 'granted',
    label: 'the decision granted the request',
  },
  excludedClassifications: ['xx.excluded'],
  windowRuleKey: WINDOW_RULE,
}

const FACTS: RouteFacts = {
  outcome: 'granted',
  linkedComponent: true,
  finalReviewBoard: 'xx.board',
  significant: true,
  originalOutcome: 'granted',
}

const NODE_PARENT: RouteParent = {
  node: 'administrative_decision',
  moveKey: null,
  classification: null,
}
const MOVE_PARENT: RouteParent = { ...NODE_PARENT, moveKey: 'issue' }
const OVERDUE_PARENT: RouteParent = { overdueClock: WINDOW_RULE, classification: null }

type Observe = (route: AppealRoute) => unknown

const selected =
  (parent: RouteParent): Observe =>
  (route) =>
    selectRoute({ appealRoutes: [route] }, parent, FACTS).ok

const served: Observe = (route) => routesServing([route], 'xx.excluded').length

const servedParent: Observe = (route) =>
  routesForParent([route], {
    classification: null,
    lifecycleKey: 'xx.permit',
    findingKinds: ['building_code'],
  }).length

const sentence: Observe = (route) =>
  withPackForTest({ ...XX_LIFECYCLE, manifest: MANIFEST, appealRoutes: [route] }, () =>
    appealRightsFromRoutes('administrative_decision', null, null),
  )

const issues: Observe = (route) => appealRouteIssues([route], MANIFEST)

const body: Observe = (route) =>
  withPackForTest({ ...XX_LIFECYCLE, manifest: MANIFEST, appealRoutes: [route] }, () =>
    routeBody(route.key),
  )

function routeProbe(
  mutate: (route: AppealRoute) => AppealRoute,
  observe: Observe,
  base: AppealRoute = ROUTE,
): FieldProbe {
  return probe<AppealRoute>({ base: () => base, mutate, observe })
}

const when = (change: Partial<NonNullable<AppealRoute['when']>>) => (r: AppealRoute) => ({
  ...r,
  when: { ...(r.when as NonNullable<AppealRoute['when']>), ...change },
})

export function appealRouteProbes(): Record<string, FieldProbe> {
  const byMove: AppealRoute = { ...ROUTE, from: { transitions: ['issue'] }, node: null }
  const overdue: AppealRoute = { ...ROUTE, from: { overdueClock: WINDOW_RULE }, node: null }
  return {
    'appeal_route.from.node': routeProbe(
      (r) => ({ ...r, from: { node: 'planning_decision' } }),
      selected(NODE_PARENT),
    ),
    'appeal_route.from.transitions': routeProbe(
      (r) => ({ ...r, from: { transitions: ['other'] } }),
      selected(MOVE_PARENT),
      byMove,
    ),
    'appeal_route.from.overdueClock': routeProbe(
      (r) => ({ ...r, from: { overdueClock: 'xx.other' } }),
      selected(OVERDUE_PARENT),
      overdue,
    ),
    'appeal_route.when.outcome': routeProbe(when({ outcome: 'denied' }), selected(NODE_PARENT)),
    'appeal_route.when.linkedComponent': routeProbe(
      when({ linkedComponent: false }),
      selected(NODE_PARENT),
    ),
    'appeal_route.when.finalReviewBoard': routeProbe(
      when({ finalReviewBoard: 'xx.other_board' }),
      selected(NODE_PARENT),
    ),
    'appeal_route.when.significant': routeProbe(
      when({ significant: false }),
      selected(NODE_PARENT),
    ),
    'appeal_route.when.originalOutcome': routeProbe(
      when({ originalOutcome: 'denied' }),
      selected(NODE_PARENT),
    ),
    'appeal_route.when.label': routeProbe(when({ label: 'the request was granted' }), sentence),
    'appeal_route.excludedClassifications': routeProbe(
      (r) => ({ ...r, excludedClassifications: ['xx.other'] }),
      served,
    ),
    'appeal_route.parentLifecycles': routeProbe(
      (r) => ({ ...r, parentLifecycles: ['xx.board'] }),
      servedParent,
      { ...byMove, parentLifecycles: ['xx.permit'] },
    ),
    'appeal_route.findingKinds': routeProbe(
      (r) => ({ ...r, findingKinds: ['zoning_ordinance'] }),
      servedParent,
      { ...byMove, findingKinds: ['building_code'] },
    ),
    'appeal_route.body': routeProbe((r) => ({ ...r, body: 'Building code board' }), body),
    'appeal_route.windowRuleKey': routeProbe(
      (r) => ({ ...r, windowRuleKey: 'xx.not_a_clock' }),
      issues,
    ),
    'appeal_route.lifecycle': routeProbe((r) => ({ ...r, lifecycle: 'xx.nowhere' }), issues),
    'appeal_route.linkKind': routeProbe((r) => ({ ...r, linkKind: 'xx.nope' }), issues),
    'appeal_route.openWith': routeProbe((r) => ({ ...r, openWith: 'decide' }), issues),
    'appeal_route.node': routeProbe((r) => ({ ...r, node: null }), issues),
  }
}
