import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { RESERVED_ACTORS } from '@/features/packs/schema/lifecycle'
import type { PlanActor } from './planTypes'

function isBody(actor: string): boolean {
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  return !(RESERVED_ACTORS as readonly string[]).includes(actor) && !roles.includes(actor)
}

export function findsComplete(t: LifecycleTransition | undefined): boolean {
  return t?.action.type === 'completeness'
}

export function completes(t: LifecycleTransition | undefined): boolean {
  return t?.purpose === 'complete' || findsComplete(t)
}

export function actorOfMove(t: LifecycleTransition | undefined): PlanActor {
  const first = t?.actors.find((a) => a !== 'operation_of_law') ?? 'official'
  if (first === 'applicant') return 'applicant'
  return isBody(first) ? 'board' : 'town'
}

const COMPLETE_TASK = 'Mark the application complete'

const PURPOSE_TASKS: ReadonlyMap<string, string> = new Map([
  ['complete', 'Start the review'],
  ['accept', 'Start the review'],
  ['open_hearing', 'Start the review'],
  ['refuse', 'Deny the application'],
  ['close', 'Close the permit'],
  ['withdraw', 'Withdraw the application'],
])

export function taskOfMove(
  t: LifecycleTransition | undefined,
  label: string,
  view: { boardKind?: string | null; boardPlan?: boolean },
): string {
  if (findsComplete(t)) return COMPLETE_TASK
  const purpose = t?.purpose
  if (purpose === undefined) return label
  const own = t?.actors[0] === view.boardKind && view.boardKind != null
  if (purpose === 'decide') {
    if (own) return 'Hold the hearing and record the decision'
    return actorOfMove(t) === 'board' ? label : 'Approve the application'
  }
  if (purpose === 'issue')
    return view.boardPlan === true ? 'Mark the approval in effect' : 'Issue the permit'
  return PURPOSE_TASKS.get(purpose) ?? label
}
