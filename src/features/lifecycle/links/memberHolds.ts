import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { EffectContext, EffectError } from '@/features/lifecycle/effects/types'
import { findActiveHold, placeHold, releaseHold } from '@/features/lifecycle/holds/caseHolds'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import { err, ok, type Result } from '@/types/result'
import { type CaseLinkRow, linksOf } from './caseLinks'
import { matchesFilter } from './memberFilter'

interface Reach {
  member: CaseRef
  link: CaseLinkRow
  to: MemberFilter
}

function reachOf(holdKind: string): Map<string, MemberFilter> {
  return new Map(
    (loadPack().linkKinds ?? []).flatMap((k) => {
      const entry = k.holdsReach?.find((r) => r.holdKind === holdKind)
      return entry === undefined ? [] : [[k.key, entry.to] as const]
    }),
  )
}

async function reachedMembers(
  tx: Tx,
  ctx: EffectContext,
  reach: Map<string, MemberFilter>,
  place: boolean,
): Promise<CaseRef[]> {
  const candidates = (await linksOf(tx, ctx.case)).flatMap((link): Reach[] => {
    const to = reach.get(link.linkKind)
    const outgoing = link.fromKind === ctx.case.kind && link.fromId === ctx.case.id
    if (to === undefined || !outgoing || link.endedOn !== null) return []
    return [{ member: { kind: link.toKind, id: link.toId }, link, to }]
  })
  const chosen = new Map<string, CaseRef>()
  for (const c of candidates) {
    const fits =
      !place ||
      (await matchesFilter(tx, c.member, c.to, c.link, ctx.signal, {
        sourceOn: ctx.effectiveOn,
        now: ctx.recordedAt,
      }))
    if (fits) chosen.set(`${c.member.kind}:${c.member.id}`, c.member)
  }
  return [...chosen.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

async function placeOn(tx: Tx, ctx: EffectContext, member: CaseRef, holdKind: string) {
  const placed = await placeHold(
    tx,
    {
      case: member,
      holdKind,
      source: ctx.case,
      placedOn: ctx.effectiveOn,
      byTransitionId: ctx.transitionId,
    },
    ctx.signal,
  )
  return placed.ok || placed.error !== 'hold_effect_failed'
}

async function releaseFrom(tx: Tx, ctx: EffectContext, member: CaseRef, holdKind: string) {
  const hold = await findActiveHold(tx, { case: member, holdKind, source: ctx.case })
  if (hold === null) return true
  const released = await releaseHold(
    tx,
    { holdId: hold.id, releasedOn: ctx.effectiveOn, byTransitionId: ctx.transitionId },
    ctx.recordedBy,
    ctx.signal,
  )
  return released.ok
}

export async function holdsOnMembers(
  tx: Tx,
  ctx: EffectContext,
  input: { holdKind: string; place: boolean },
  _signal: AbortSignal,
): Promise<Result<void, EffectError>> {
  const reach = reachOf(input.holdKind)
  if (reach.size === 0) return err('no_members')
  for (const member of await reachedMembers(tx, ctx, reach, input.place)) {
    await lockCaseRow(tx, member)
    const done = input.place
      ? await placeOn(tx, ctx, member, input.holdKind)
      : await releaseFrom(tx, ctx, member, input.holdKind)
    if (!done) return err(input.place ? 'hold_exists' : 'hold_not_active')
  }
  return ok(undefined)
}
