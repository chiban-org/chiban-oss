import type { DbOrTx, Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError, MoveRecord } from '@/features/lifecycle/runner/types'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import { RESERVED_ACTORS } from '@/features/packs/schema/lifecycle'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'
import { err, type Result } from '@/types/result'
import { type CaseLinkRow, linkKindOf, linksOf } from './caseLinks'

export interface ParentInvocation {
  child: CaseRef
  childTransitionId: string
  link: CaseLinkRow
  transitionKey: string
  decidedBy: DeciderRef
  effectiveOn: CivilDate
  payload: Record<string, unknown>
}

function payloadFor(
  stepType: string,
  input: { effectiveOn: CivilDate; payload: Record<string, unknown> },
  note: string,
): Record<string, unknown> | null {
  if (stepType === 'staff_action') return { acted_on: input.effectiveOn, note }
  if (stepType === 'court_ruling') return input.payload
  return null
}

export interface LinkedInvocation {
  target: CaseRef
  child: CaseRef
  childTransitionId: string
  link: CaseLinkRow
  transitionKey: string
  decidedBy: DeciderRef | null
  effectiveOn: CivilDate
  payload: Record<string, unknown>
  kindInput?: Record<string, string>
}

function reservedDeciderOf(actors: readonly string[]): DeciderRef | null {
  const found = RESERVED_ACTORS.find((a) => a !== 'operation_of_law' && actors.includes(a))
  return found === undefined ? null : { kind: 'reserved', actor: found }
}

export async function invokeLinked(
  tx: Tx,
  input: LinkedInvocation,
  signal: AbortSignal,
  now: Date,
): Promise<Result<MoveRecord, MoveError>> {
  await lockVestingPartners(tx, input.target)
  const row = await lockCaseRow(tx, input.target)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('invalid_transition')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = transitionOf(lifecycle, input.transitionKey)
  if (transition === null) return err('invalid_transition')
  const label = linkKindOf(input.link.linkKind)?.label ?? input.link.linkKind
  const payload = payloadFor(transition.action.type, input, `Recorded through ${label}`)
  const decidedBy = input.decidedBy ?? reservedDeciderOf(transition.actors)
  if (payload === null || decidedBy === null) return err('payload_invalid')
  return await runMove(
    tx,
    {
      case: input.target,
      transitionKey: input.transitionKey,
      expectedRowVersion: row.rowVersion,
      payload,
      effectiveOn: input.effectiveOn,
      decidedBy,
      recordedBy: { kind: 'system', job: 'child-effect' },
      via: {
        kind: 'child_effect',
        child: input.child,
        childTransitionId: input.childTransitionId,
        linkId: input.link.id,
      },
      ...(input.kindInput === undefined ? {} : { kindInput: input.kindInput }),
    },
    signal,
    now,
  )
}

export async function invokeOnParent(
  tx: Tx,
  input: ParentInvocation,
  signal: AbortSignal,
  now: Date,
): Promise<Result<MoveRecord, MoveError>> {
  return await invokeLinked(
    tx,
    { ...input, target: { kind: input.link.toKind, id: input.link.toId } },
    signal,
    now,
  )
}

export async function parentLinkThrough(
  db: DbOrTx,
  child: CaseRef,
  linkKind: string,
): Promise<{ link: CaseLinkRow; parent: CaseRef } | null> {
  const link = (await linksOf(db, child))
    .filter(
      (l) =>
        l.linkKind === linkKind &&
        l.endedOn === null &&
        l.fromKind === child.kind &&
        l.fromId === child.id,
    )
    .at(-1)
  return link === undefined ? null : { link, parent: { kind: link.toKind, id: link.toId } }
}
