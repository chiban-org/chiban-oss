import '@/test/panelForm'
import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { dueOf } from '@/features/clocks/clockDue'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import type { PanelDecider } from '@/features/lifecycle/panel/moveDeciders'
import { moveRefusal } from '@/features/lifecycle/panel/moveRefusals'
import { MOVE_ERRORS } from '@/features/lifecycle/runner/types'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { bindingInForce } from '@/features/slots/caseBindings'
import { slotChoiceValue } from '@/features/slots/slotChoices'
import { type ActionResult, errorCopy } from '@/server/actionRunner'
import { boardIdOf } from '@/test/boardFixtures'
import { at16, type LifecycleWorld } from '@/test/lifecycleFixtures'
import { type BoardVote, NO_MEETING, postBoardVote } from '@/test/packSuite/fitCheckBoardVote'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

export { clockRows } from '@/test/lifecycleFixtures'

const signal = new AbortController().signal

export type DeciderPick = { name: string } | { value: string } | { slot: string }

export interface PanelHow {
  entries?: Readonly<Record<string, string>>
  decider?: DeciderPick
  actor?: Actor
  vote?: BoardVote
}

export interface ActionHow {
  action: (formData: FormData) => Promise<ActionResult>
  entries: Readonly<Record<string, string>>
  actor?: Actor
}

export type MoveHow = PanelHow | ActionHow

export interface MoveOutcome {
  error: string | null
}

export interface VoteOptions {
  for?: number
  against?: number
  bodySize?: number
  decider?: DeciderPick
  board?: string
}

export function staff(entries: Readonly<Record<string, string>> = {}): PanelHow {
  return { entries }
}

export function vote(outcome: string, options: VoteOptions = {}): PanelHow {
  const entries: Record<string, string> = {
    outcome,
    motion: `Move to ${outcome.replaceAll('_', ' ')}`,
    votes_for: String(options.for ?? 3),
    votes_against: String(options.against ?? 0),
    votes_abstain: '0',
    votes_recused: '0',
  }
  if (options.bodySize !== undefined) entries.body_size = String(options.bodySize)
  const board: BoardVote = {
    outcome,
    for: options.for ?? 3,
    against: options.against ?? 0,
    ...(options.board === undefined ? {} : { board: options.board }),
  }
  const how: PanelHow = { entries, vote: board }
  return options.decider === undefined ? how : { ...how, decider: options.decider }
}

function deciderValue(d: PanelDecider): string {
  return d.kind === 'slot' ? slotChoiceValue(d.bindingId) : d.userId
}

function offeredDecider(
  deciders: readonly PanelDecider[],
  pick: { name: string } | undefined,
): string | undefined {
  if (pick !== undefined) {
    const named = deciders.find((d) => d.name.includes(pick.name))
    return named === undefined ? `unoffered:${pick.name}` : deciderValue(named)
  }
  const first = deciders[0]
  const onlySlots = deciders.every((d) => d.kind === 'slot')
  return onlySlots && first !== undefined ? deciderValue(first) : undefined
}

async function chosenDecider(
  db: Db,
  at: { ref: CaseRef; on: string; deciders: readonly PanelDecider[] },
  pick: DeciderPick | undefined,
): Promise<string | undefined> {
  if (pick !== undefined && 'value' in pick) return pick.value
  if (pick !== undefined && 'slot' in pick) {
    const binding = await bindingInForce(db, at.ref, pick.slot, at.on as CivilDate)
    return binding === null ? `unbound:${pick.slot}` : slotChoiceValue(binding.id)
  }
  return offeredDecider(at.deciders, pick)
}

async function problemCodes(): Promise<string[]> {
  const modules = await Promise.all([
    import('@/features/lifecycle/vocabulary/caseFacts/index'),
    import('@/features/lifecycle/vocabulary/clockEvents/index'),
    import('@/features/lifecycle/vocabulary/clockExtensions/index'),
    import('@/features/lifecycle/vocabulary/clockStarts/index'),
    import('@/features/lifecycle/vocabulary/feeLines/index'),
    import('@/features/lifecycle/vocabulary/fines/index'),
    import('@/features/lifecycle/vocabulary/links/index'),
    import('@/features/lifecycle/vocabulary/otherCases/index'),
    import('@/features/lifecycle/vocabulary/refunds/index'),
    import('@/features/lifecycle/vocabulary/ruleReach/index'),
    import('@/features/lifecycle/vocabulary/steps/index'),
    import('@/features/lifecycle/vocabulary/votes/index'),
  ])
  const fromModules = modules.flatMap((m) =>
    Object.entries(m.PROBLEM_COPY as Record<string, unknown>)
      .filter(([, copy]) => typeof copy === 'string')
      .map(([code]) => code),
  )
  return [...fromModules, ...BOARD_DECISION_ERRORS]
}

const BOARD_DECISION_ERRORS = [
  'hearing_not_held',
  'hearing_required',
  'meeting_required',
  'votes_inconsistent',
  'invalid_state',
  'before_meeting',
  'future_date',
  'already_final',
  'before_receipt',
  'before_acceptance',
  'legislative_body_decides',
]

const DATE_OUT_OF_RANGE = 'Enter a date within the range shown for this step.'

async function codeOf(
  db: Db,
  attempt: { actor: Actor; ref: CaseRef; transitionKey: string; now: Date },
  copy: string,
): Promise<string> {
  if (copy === DATE_OUT_OF_RANGE) return 'date_out_of_range'
  const { actor, ref, transitionKey, now } = attempt
  const blocked = await blockedMoves(db, ref, actor, signal, now)
  const hints = blocked.find((b) => b.transitionKey === transitionKey)
  const moveError =
    MOVE_ERRORS.find((code) => moveRefusal(code, hints) === copy) ??
    MOVE_ERRORS.find((code) => errorCopy(code) === copy)
  if (moveError !== undefined) return moveError
  const problem = (await problemCodes()).find((code) => moveProblemCopy(code) === copy)
  return problem ?? copy
}

export async function move(
  db: Db,
  world: LifecycleWorld,
  ref: CaseRef,
  transitionKey: string,
  how: MoveHow,
  on: string,
): Promise<MoveOutcome> {
  const now = at16(on)
  const actor = how.actor ?? world.staff
  const panel = await loadCasePanel(db, ref, actor, signal, now)
  const offered = panel?.moves.find((m) => m.transitionKey === transitionKey)
  if (panel === null || offered === undefined) return { error: 'not_offered' }
  let result: ActionResult
  if ('action' in how) {
    result = await postAction(db, actor, how.action, { ...how.entries }, now)
  } else if (offered.form === 'board_decision') {
    if (how.vote === undefined) return { error: 'board_decision_needs_vote' }
    const posted = await postBoardVote(db, actor, {
      ref,
      vote: how.vote,
      deciders: offered.deciders,
      on,
    })
    if (posted === NO_MEETING) return { error: NO_MEETING }
    result = posted
  } else {
    const decidedBy = await chosenDecider(db, { ref, on, deciders: offered.deciders }, how.decider)
    result = await submitPanelForm(
      db,
      actor,
      ref,
      transitionKey,
      { [offered.dateKey]: on, ...how.entries },
      now,
      decidedBy === undefined ? {} : { decidedBy },
    )
  }
  if (result.ok) return { error: null }
  return { error: await codeOf(db, { actor, ref, transitionKey, now }, result.error) }
}

export async function clockDue(db: Db, ref: CaseRef, ruleKey: string): Promise<CivilDate | null> {
  const latest = (await clocksForCase(db, ref)).filter((c) => c.ruleKey === ruleKey).at(-1)
  return latest === undefined ? null : dueOf(latest)
}

const FICTIONAL_BYLAW = 'Vellmora Town Bylaw 3'

export async function bindSlot(
  db: Db,
  world: { admin: Actor },
  boardKindBySlot: Readonly<Record<string, string>>,
  on: string,
): Promise<MoveOutcome> {
  const entries: Record<string, string> = {}
  for (const [slot, boardKind] of Object.entries(boardKindBySlot)) {
    entries[`${slot}||board`] = await boardIdOf(db, boardKind)
    entries[`${slot}||effect`] = ''
    entries[`${slot}||bylawTitle`] = FICTIONAL_BYLAW
    entries[`${slot}||bylawAdoptedOn`] = on
  }
  const { publishAuthorityAction } = await import('@/app/(staff)/staff/settings/authority/actions')
  const published = await postAction(db, world.admin, publishAuthorityAction, entries, at16(on))
  return { error: published.ok ? null : published.error }
}
