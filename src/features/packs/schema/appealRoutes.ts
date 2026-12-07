import { z } from 'zod'
import { APPEAL_NODE_KINDS, type AppealNodeKind } from './appeals'
import { BoardKindSchema } from './boards'
import { clockRulesOf } from './conditionReferences'
import { shapeOf } from './linkKindFields'
import type { PackManifestData } from './manifest'

const NodeKindSchema = z.enum(APPEAL_NODE_KINDS)

export const AppealRouteWhenSchema = z.object({
  outcome: z.enum(['granted', 'denied']).optional(),
  linkedComponent: z.boolean().optional(),
  finalReviewBoard: BoardKindSchema.optional(),
  significant: z.boolean().optional(),
  originalOutcome: z.enum(['granted', 'denied']).optional(),
  label: z.string().min(1),
})

export const AppealRouteFromSchema = z.union([
  z.object({ node: NodeKindSchema }),
  z.object({ transitions: z.array(z.string().min(1)).min(1) }),
  z.object({ overdueClock: z.string().min(1) }),
])

export const AppealRouteSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  from: AppealRouteFromSchema,
  when: AppealRouteWhenSchema.optional(),
  excludedClassifications: z.array(z.string().min(1)).optional(),
  lifecycle: z.string().min(1).optional(),
  linkKind: z.string().min(1).optional(),
  openWith: z.string().min(1).optional(),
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

function lifecycleIssues(r: AppealRouteData, lifecycles: Lifecycles, m: PackManifestData) {
  if (r.lifecycle === undefined) return []
  const at = `appealRoute ${r.key}:`
  if (r.linkKind === undefined || r.openWith === undefined) {
    return [`${at} names lifecycle without linkKind and openWith`]
  }
  const issues: string[] = []
  const appeal = lifecycles.filter((l) => l.key === r.lifecycle && l.caseKind === 'appeal')
  if (appeal.length === 0) issues.push(`${at} lifecycle ${r.lifecycle} is not an appeal lifecycle`)
  const opening = appeal.some((l) =>
    l.transitions.some((t) => {
      const from = Array.isArray(t.from) ? t.from : [t.from]
      return t.key === r.openWith && from.includes(l.initial)
    }),
  )
  if (appeal.length > 0 && !opening) {
    issues.push(
      `${at} openWith ${r.openWith} is not a transition from the initial state of ${r.lifecycle}`,
    )
  }
  const link = (m.linkKinds ?? []).find((k) => k.key === r.linkKind)
  if (link === undefined || shapeOf(link) !== 'child' || link.from !== 'appeal') {
    issues.push(`${at} linkKind ${r.linkKind} is not a child link from appeal`)
  }
  return issues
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

export function appealRouteIssues(routes: readonly unknown[], m: PackManifestData): string[] {
  const lifecycles = m.lifecycles ?? []
  const clocks = new Set(clockRulesOf(m).map((r) => r.key))
  return routes.flatMap((raw, index) => {
    const parsed = AppealRouteSchema.safeParse(raw)
    if (!parsed.success) return [`appealRoute ${index}: does not parse`]
    const r = parsed.data
    const window =
      r.windowRuleKey !== null && !clocks.has(r.windowRuleKey)
        ? [`appealRoute ${r.key}: windowRuleKey ${r.windowRuleKey} is not a clock rule`]
        : []
    return [...lifecycleIssues(r, lifecycles, m), ...window, ...fromIssues(r, lifecycles, clocks)]
  })
}
