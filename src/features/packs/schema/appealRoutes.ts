import { z } from 'zod'
import { latestLifecycle } from '@/features/lifecycle/choose/lifecycleFor'
import { DECISION_CLASSES } from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
import { filingActorIssues, linkTargetIssues } from './appealRouteFit'
import { APPEAL_NODE_KINDS, type AppealNodeKind } from './appeals'
import { BoardKindSchema } from './boards'
import { clockRulesOf } from './conditionReferences'
import { shapeOf } from './linkKindFields'
import type { PackManifestData } from './manifest'

const NodeKindSchema = z.enum(APPEAL_NODE_KINDS)

export const NOTICE_RECEIVED_FIELD = 'notice_received_on'

export const APPEAL_FINDING_KINDS = [
  'zoning_ordinance',
  'building_code',
  'permit_condition',
  'approved_plan',
  'board_decision',
  'other_local_ordinance',
] as const

export const AppealRouteWhenSchema = z.object({
  outcome: z.enum(['granted', 'denied']).optional(),
  linkedComponent: z.boolean().optional(),
  finalReviewBoard: BoardKindSchema.optional(),
  significant: z.boolean().optional(),
  originalOutcome: z.enum(['granted', 'denied']).optional(),
  decisionClass: z.array(z.enum(DECISION_CLASSES)).min(1).optional(),
  label: z.string().min(1),
})

export const AppealRouteFromSchema = z.union([
  z.strictObject({ node: NodeKindSchema }),
  z.strictObject({ transitions: z.array(z.string().min(1)).min(1) }),
  z.strictObject({ overdueClock: z.string().min(1) }),
])

export const AppealRouteSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  body: z.string().min(1).optional(),
  from: AppealRouteFromSchema,
  when: AppealRouteWhenSchema.optional(),
  excludedClassifications: z.array(z.string().min(1)).optional(),
  parentLifecycles: z.array(z.string().min(1)).min(1).optional(),
  findingKinds: z.array(z.enum(APPEAL_FINDING_KINDS)).min(1).optional(),
  lifecycle: z.string().min(1),
  linkKind: z.string().min(1),
  openWith: z.string().min(1),
  windowRuleKey: z.string().min(1).nullable(),
  windowStartsFrom: z.literal('appellant_notice_receipt').optional(),
  admittedWhileHeld: z.literal(true).optional(),
  node: NodeKindSchema.nullable(),
  citation: z.object({ label: z.string().min(1), url: z.string().url() }),
})
export type AppealRouteData = z.infer<typeof AppealRouteSchema>

export function routeFromNode(route: AppealRouteData): AppealNodeKind | null {
  return 'node' in route.from ? route.from.node : null
}

type Lifecycles = NonNullable<PackManifestData['lifecycles']>

function receiptIssues(r: AppealRouteData, appeal: Lifecycles[number] | null): string[] {
  if (!('transitions' in r.from) || r.windowStartsFrom === undefined) return []
  const opener = appeal?.transitions.find((t) => t.key === r.openWith)
  const fields = (opener?.action.extraFields as { key: string }[] | undefined) ?? []
  return fields.some((f) => f.key === NOTICE_RECEIVED_FIELD)
    ? []
    : [
        `appealRoute ${r.key}: windowStartsFrom needs ${r.openWith} to declare ${NOTICE_RECEIVED_FIELD}`,
      ]
}

function lifecycleIssues(r: AppealRouteData, lifecycles: Lifecycles, m: PackManifestData) {
  const at = `appealRoute ${r.key}:`
  const issues: string[] = []
  const latest = latestLifecycle({ lifecycles }, r.lifecycle)
  const appeal = latest?.caseKind === 'appeal' ? latest : null
  if (appeal === null) issues.push(`${at} lifecycle ${r.lifecycle} is not an appeal lifecycle`)
  const opening = appeal?.transitions.some((t) => {
    const from = Array.isArray(t.from) ? t.from : [t.from]
    return t.key === r.openWith && from.includes(appeal.initial)
  })
  if (appeal !== null && opening !== true) {
    issues.push(
      `${at} openWith ${r.openWith} is not a transition from the initial state of ${r.lifecycle}`,
    )
  }
  const link = (m.linkKinds ?? []).find((k) => k.key === r.linkKind)
  if (link === undefined || shapeOf(link) !== 'child' || link.from !== 'appeal') {
    issues.push(`${at} linkKind ${r.linkKind} is not a child link from appeal`)
  }
  issues.push(...receiptIssues(r, appeal))
  issues.push(...filingActorIssues(r, appeal, m))
  if (link !== undefined && !('overdueClock' in r.from) && link.targetsMove !== true) {
    issues.push(`${at} linkKind ${r.linkKind} targets a move but does not declare targetsMove`)
  }
  return issues
}

function parentIssues(r: AppealRouteData, lifecycles: Lifecycles, m: PackManifestData) {
  const at = `appealRoute ${r.key}:`
  const declared = new Set(lifecycles.map((l) => l.key))
  const unknown = (r.parentLifecycles ?? [])
    .filter((key) => !declared.has(key))
    .map((key) => `${at} parentLifecycles names ${key}, which no lifecycle declares`)
  const link = (m.linkKinds ?? []).find((k) => k.key === r.linkKind)
  const findings =
    r.findingKinds !== undefined && link?.to !== 'enforcement_case'
      ? [`${at} findingKinds needs a link kind to an enforcement case`]
      : []
  return [...unknown, ...findings, ...linkTargetIssues(r, lifecycles, m)]
}

function nodeIssues(r: AppealRouteData): string[] {
  const at = `appealRoute ${r.key}:`
  if ('node' in r.from) {
    return r.node === null ? [`${at} a route from a decision node needs the node it writes`] : []
  }
  return r.node === null
    ? []
    : [
        `${at} a route from a move or an overdue clock writes no challenge node, so node must be null`,
      ]
}

function fromIssues(r: AppealRouteData, lifecycles: Lifecycles, clocks: ReadonlySet<string>) {
  const at = `appealRoute ${r.key}:`
  if ('transitions' in r.from) {
    const declared = new Set(lifecycles.flatMap((l) => l.transitions.map((t) => t.key)))
    return r.from.transitions
      .filter((t) => !declared.has(t))
      .map((t) => `${at} from transition ${t} is not declared by any lifecycle`)
  }
  if ('overdueClock' in r.from && !clocks.has(r.from.overdueClock)) {
    return [`${at} from overdueClock ${r.from.overdueClock} is not a clock rule`]
  }
  return []
}

export function appealRouteIssuesByRoute(
  routes: readonly unknown[],
  m: PackManifestData,
): string[][] {
  const lifecycles = m.lifecycles ?? []
  const clocks = new Set(clockRulesOf(m).map((r) => r.key))
  return routes.map((raw, index) => {
    const parsed = AppealRouteSchema.safeParse(raw)
    if (!parsed.success) return [`appealRoute ${index}: does not parse`]
    const r = parsed.data
    const window =
      r.windowRuleKey !== null && !clocks.has(r.windowRuleKey)
        ? [`appealRoute ${r.key}: windowRuleKey ${r.windowRuleKey} is not a clock rule`]
        : []
    return [
      ...lifecycleIssues(r, lifecycles, m),
      ...parentIssues(r, lifecycles, m),
      ...window,
      ...fromIssues(r, lifecycles, clocks),
      ...nodeIssues(r),
    ]
  })
}

export function appealRouteIssues(routes: readonly unknown[], m: PackManifestData): string[] {
  return appealRouteIssuesByRoute(routes, m).flat()
}
