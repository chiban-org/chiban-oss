import { and, desc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseLinks, caseTransitions, type DecisionCondition } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { conditionsOf } from '../bodyVoteRules'
import type { StepAction } from '../params'

export interface ChildDecision {
  outcome: string | null
  conditions: DecisionCondition[]
}

interface LinkParam {
  link: string
}

interface OutcomeFrom extends LinkParam {
  map: Readonly<Record<string, string>>
}

export function directingLinks(params: StepAction): string[] {
  const links = [params.conditionsFrom, params.outcomeFrom] as (LinkParam | undefined)[]
  return [...new Set(links.flatMap((l) => (l === undefined ? [] : [l.link])))]
}

async function childOf(db: DbOrTx, parent: CaseRef, link: string): Promise<CaseRef | null> {
  const [row] = await db
    .select({ kind: caseLinks.fromKind, id: caseLinks.fromId })
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.linkKind, link),
        eq(caseLinks.toKind, parent.kind),
        eq(caseLinks.toId, parent.id),
        isNull(caseLinks.endedOn),
      ),
    )
    .orderBy(desc(caseLinks.createdAt), desc(caseLinks.id))
    .limit(1)
  return row ?? null
}

export async function childDecisionOf(
  db: DbOrTx,
  parent: CaseRef,
  link: string,
): Promise<ChildDecision | null> {
  const child = await childOf(db, parent, link)
  if (child === null) return null
  const moves = await db
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, child.kind),
        eq(caseTransitions.caseId, child.id),
        isNull(caseTransitions.supersededBy),
        isNull(caseTransitions.supersededAt),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
  const decision = moves.find((m) => {
    const lifecycle = pinnedLifecycle(loadPack(), m.lifecycleKey, m.lifecycleVersion)
    return transitionOf(lifecycle, m.transitionKey)?.purpose === 'decide'
  })
  if (decision === undefined) return null
  const payload = decision.payload as Record<string, unknown>
  return { outcome: decision.outcome, conditions: conditionsOf(payload.conditions) }
}

function adoptedKey(c: DecisionCondition): string {
  return JSON.stringify([c.text.trim(), c.precedent])
}

export function childDirectedProblem(
  params: StepAction,
  payload: Record<string, unknown>,
  children: ReadonlyMap<string, ChildDecision | null>,
): string | null {
  const outcomeFrom = params.outcomeFrom as OutcomeFrom | undefined
  if (outcomeFrom !== undefined) {
    const childOutcome = children.get(outcomeFrom.link)?.outcome ?? null
    const directed =
      childOutcome === null ? undefined : new Map(Object.entries(outcomeFrom.map)).get(childOutcome)
    if (directed !== undefined && directed !== payload.outcome)
      return `outcome_directed:${directed}`
  }
  const conditionsFrom = params.conditionsFrom as LinkParam | undefined
  if (conditionsFrom === undefined) return null
  const adopted = new Set(conditionsOf(payload.conditions).map(adoptedKey))
  const required = children.get(conditionsFrom.link)?.conditions ?? []
  return required.every((c) => adopted.has(adoptedKey(c))) ? null : 'child_conditions_missing'
}

export async function childDirectedVoteProblem(
  db: DbOrTx,
  ref: CaseRef,
  params: StepAction,
  payload: Record<string, unknown>,
): Promise<string | null> {
  const links = directingLinks(params)
  if (links.length === 0) return null
  const children = new Map<string, ChildDecision | null>()
  for (const link of links) children.set(link, await childDecisionOf(db, ref, link))
  return childDirectedProblem(params, payload, children)
}
