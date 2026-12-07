import { isChallengeKind } from '@/features/appeals/challengeNodes'
import type {
  AppealNodeKind,
  AppealRoute,
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
  LinkKind,
  StatePack,
} from '@/features/packs/schema'
import { XX_COURT_PETITION, xxAppealCite } from './appealCaseLifecycles'

export const XX_ROUTE_APPEAL_OF = 'xx.route_appeal_of'
export const XX_ROUTE_BOARD_APPEAL_KEY = 'xx.route_board_appeal'
export const XX_ROUTE_REHEARING_KEY = 'xx.route_rehearing'

const BOARD = 'review_panel'
const DECISION_OUTCOMES = ['approved', 'approved_with_conditions', 'denied']

const lodged: LifecycleState = { key: 'lodged', label: 'Lodged', category: 'intake' }
const filed: LifecycleState = { key: 'filed', label: 'Filed', category: 'open' }
const closed: LifecycleState = {
  key: 'closed',
  label: 'Closed',
  category: 'closed_other',
  terminal: true,
}
const withdrawn: LifecycleState = {
  key: 'withdrawn',
  label: 'Withdrawn',
  category: 'closed_other',
  terminal: true,
}

const staffMove = (key: string, label: string, from: string | string[], to: string) =>
  ({
    key,
    label,
    from,
    to,
    action: { type: 'staff_action' },
    actors: ['official'],
  }) satisfies LifecycleTransition

const fileMove = staffMove('file', 'File the appeal', 'lodged', 'filed')
const withdrawMove: LifecycleTransition = {
  ...staffMove('withdraw', 'Withdraw', 'filed', 'withdrawn'),
  purpose: 'withdraw',
}

function routeLifecycle(key: string, states: LifecycleState[], moves: LifecycleTransition[]) {
  const lifecycle: Lifecycle = {
    key,
    version: 1,
    caseKind: 'appeal',
    initial: 'lodged',
    states: [lodged, filed, ...states, closed, withdrawn],
    transitions: [fileMove, ...moves, withdrawMove],
  }
  return lifecycle
}

const boardDecision = (parent: 'challenge_node' | undefined): LifecycleTransition['effects'] => [
  {
    type: 'add_decision_node',
    kind: 'appeals_decision',
    ...(parent === undefined ? {} : { parent }),
  },
  { type: 'emit_on_parent', event: 'board_vote' },
]

export const XX_ROUTE_BOARD_APPEAL = routeLifecycle(
  XX_ROUTE_BOARD_APPEAL_KEY,
  [{ key: 'decided', label: 'Decided', category: 'decided' }],
  [
    {
      key: 'decide',
      label: 'Board decision on the appeal',
      from: 'filed',
      to: 'decided',
      action: { type: 'body_vote', outcomes: DECISION_OUTCOMES, uncounted: true },
      actors: [BOARD],
      citation: xxAppealCite('5'),
      effects: boardDecision('challenge_node'),
    },
    staffMove('close', 'Close the appeal', 'decided', 'closed'),
  ],
)

export const XX_ROUTE_COMPONENT_APPEAL_KEY = 'xx.route_component_appeal'

export const XX_ROUTE_COMPONENT_APPEAL = routeLifecycle(
  XX_ROUTE_COMPONENT_APPEAL_KEY,
  [{ key: 'decided', label: 'Decided', category: 'decided' }],
  [
    {
      key: 'decide',
      label: 'Board decision on the linked component',
      from: 'filed',
      to: 'decided',
      action: { type: 'body_vote', outcomes: DECISION_OUTCOMES, uncounted: true },
      actors: [BOARD],
      citation: xxAppealCite('5'),
      effects: [{ type: 'add_decision_node', kind: 'appeals_decision', parent: 'challenge_node' }],
    },
    staffMove('close', 'Close the appeal', 'decided', 'closed'),
  ],
)

export const XX_ROUTE_REHEARING = routeLifecycle(
  XX_ROUTE_REHEARING_KEY,
  [
    { key: 'granted', label: 'Rehearing granted', category: 'open' },
    { key: 'rehearing_refused', label: 'Rehearing denied', category: 'decided' },
    { key: 'redecided', label: 'Decided again', category: 'decided' },
  ],
  [
    {
      key: 'rule',
      label: 'Board vote on the motion',
      from: 'filed',
      to: { rehearing_granted: 'granted', rehearing_denied: 'rehearing_refused' },
      action: {
        type: 'body_vote',
        outcomes: ['rehearing_granted', 'rehearing_denied'],
        uncounted: true,
      },
      actors: [BOARD],
      citation: xxAppealCite('5'),
      effects: [
        {
          type: 'add_decision_node',
          kind: 'rehearing_outcome',
          parent: 'challenge_node',
          nodeOutcomes: { rehearing_granted: 'granted', rehearing_denied: 'denied' },
        },
        { type: 'emit_on_parent', event: 'rehearing_vote' },
      ],
    },
    {
      key: 'redecide',
      label: 'Board decision after rehearing',
      from: 'granted',
      to: 'redecided',
      action: { type: 'body_vote', outcomes: DECISION_OUTCOMES, uncounted: true },
      actors: [BOARD],
      citation: xxAppealCite('5'),
      effects: boardDecision(undefined),
    },
    staffMove('close', 'Close the motion', ['rehearing_refused', 'redecided'], 'closed'),
  ],
)

export const XX_ROUTE_LIFECYCLES: Lifecycle[] = [
  XX_ROUTE_BOARD_APPEAL,
  XX_ROUTE_COMPONENT_APPEAL,
  XX_ROUTE_REHEARING,
  XX_COURT_PETITION,
]

export const XX_ROUTE_LINK: LinkKind = {
  key: XX_ROUTE_APPEAL_OF,
  label: 'Appeal of',
  shape: 'child',
  from: 'appeal',
  to: 'application',
  targetsMove: true,
  mayReopen: true,
}

const LIFECYCLE_OF_NODE: Partial<Record<AppealNodeKind, string>> = {
  board_appeal: XX_ROUTE_BOARD_APPEAL_KEY,
  rehearing_motion: XX_ROUTE_REHEARING_KEY,
  court_petition: XX_COURT_PETITION.key,
}

export type RouteOnNode = Omit<AppealRoute, 'lifecycle' | 'linkKind' | 'openWith'>

export function routeOnCase(route: RouteOnNode, linkKind = XX_ROUTE_APPEAL_OF): AppealRoute {
  const component = route.when?.linkedComponent === true && route.node === 'board_appeal'
  const lifecycle = component
    ? XX_ROUTE_COMPONENT_APPEAL_KEY
    : (LIFECYCLE_OF_NODE[route.node ?? 'board_appeal'] ?? XX_ROUTE_BOARD_APPEAL_KEY)
  return { ...route, lifecycle, linkKind, openWith: 'file' }
}

function opensACase(route: RouteOnNode): boolean {
  return route.node === null || isChallengeKind(route.node)
}

function byKey<T extends { key: string }>(base: readonly T[], added: readonly T[]): T[] {
  const keys = new Set(base.map((x) => x.key))
  return [...base, ...added.filter((x) => !keys.has(x.key))]
}

export function withRouteLifecycles(pack: StatePack): StatePack {
  const { manifest } = pack
  return {
    ...pack,
    manifest: {
      ...manifest,
      lifecycles: byKey(manifest.lifecycles ?? [], XX_ROUTE_LIFECYCLES),
      linkKinds: byKey(manifest.linkKinds ?? [], [XX_ROUTE_LINK]),
    },
  }
}

export function withRouteCases(
  pack: StatePack,
  routes: readonly RouteOnNode[],
  linkKind?: string,
): StatePack {
  return {
    ...withRouteLifecycles(pack),
    appealRoutes: routes.filter(opensACase).map((r) => routeOnCase(r, linkKind)),
  }
}
