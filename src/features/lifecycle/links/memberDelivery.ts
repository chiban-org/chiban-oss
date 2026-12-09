import { and, eq, isNotNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseEvents } from '@/db/schema'
import type { DecisionFacts } from '@/features/clocks/startFacts'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { afterCaseEvents } from '@/features/lifecycle/runner/afterEvents'
import { runClockStep } from '@/features/lifecycle/runner/clockStep'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { type CaseEventRow, caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { LinkKind } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { boardOfPayload } from '@/features/projects/finalReviewBoard'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import type { CivilDate } from '@/types/civilDate'
import { type CaseLinkRow, linksOf } from './caseLinks'
import { matchesFilter } from './memberFilter'

type Delivering = LinkKind & { delivers: NonNullable<LinkKind['delivers']> }

interface Run {
  signal: AbortSignal
  now: Date
}

interface Delivery {
  member: CaseRef
  link: CaseLinkRow
  kind: Delivering
  from: CaseRef
  source: CaseEventRow
}

function deliveringKinds(): Map<string, Delivering> {
  const kinds = (loadPack().linkKinds ?? []).filter(
    (k): k is Delivering => k.delivers !== undefined,
  )
  return new Map(kinds.map((k) => [k.key, k]))
}

const isFrom = (l: CaseLinkRow, ref: CaseRef) => l.fromKind === ref.kind && l.fromId === ref.id
const isTo = (l: CaseLinkRow, ref: CaseRef) => l.toKind === ref.kind && l.toId === ref.id
const byMemberId = (a: Delivery, b: Delivery) =>
  a.member.id < b.member.id ? -1 : a.member.id > b.member.id ? 1 : 0

async function liveSourceEvents(tx: Tx, source: CaseRef): Promise<CaseEventRow[]> {
  const superseded = new Set(
    (await caseTransitionsFor(tx, source)).filter((t) => t.supersededBy !== null).map((t) => t.id),
  )
  return (await caseEventsFor(tx, source)).filter(
    (e) => e.sourceId === null || e.source !== 'transition' || !superseded.has(e.sourceId),
  )
}

async function deliveredFacts(tx: Tx, d: Delivery): Promise<DecisionFacts> {
  if (d.source.source !== 'transition' || d.source.sourceId === null) return {}
  const move = (await caseTransitionsFor(tx, d.from)).find((t) => t.id === d.source.sourceId)
  const board = move === undefined ? null : boardOfPayload(move.payload)
  return board === null ? {} : { finalReviewBoard: board }
}

function qualifies(tx: Tx, d: Delivery, run: Run): Promise<boolean> {
  return matchesFilter(tx, d.member, d.kind.delivers.to, d.link, run.signal, {
    sourceOn: d.source.effectiveOn,
    now: run.now,
  })
}

async function originOf(tx: Tx, source: CaseEventRow): Promise<string> {
  const [row] = await tx
    .select({ from: caseEvents.deliveredFrom })
    .from(caseEvents)
    .where(eq(caseEvents.id, source.id))
  return row?.from ?? source.id
}

async function holdsEvent(tx: Tx, ref: CaseRef, eventId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: caseEvents.id })
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.id, eventId),
        eq(caseEvents.caseKind, ref.kind),
        eq(caseEvents.caseId, ref.id),
      ),
    )
  return row !== undefined
}

async function deliverOne(tx: Tx, d: Delivery, run: Run): Promise<void> {
  const origin = await originOf(tx, d.source)
  if (await holdsEvent(tx, d.member, origin)) return
  const facts = await deliveredFacts(tx, d)
  const instanceKey = d.source.instanceKey ?? null
  const [made] = await tx
    .insert(caseEvents)
    .values({
      caseKind: d.member.kind,
      caseId: d.member.id,
      eventKey: d.source.key,
      effectiveOn: d.source.effectiveOn,
      source: 'link',
      sourceId: d.source.sourceId,
      payload: instanceKey === null ? facts : { ...facts, instance_key: instanceKey },
      deliveredFrom: origin,
      recordedAt: run.now,
    })
    .onConflictDoNothing({
      target: [caseEvents.caseKind, caseEvents.caseId, caseEvents.deliveredFrom],
    })
    .returning()
  if (made === undefined) return
  await lockVestingPartners(tx, d.member)
  const row = await lockCaseRow(tx, d.member)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return
  const event: CaseEventRow = {
    id: made.id,
    key: made.eventKey,
    seq: made.seq,
    effectiveOn: made.effectiveOn as CivilDate,
    source: made.source,
    sourceId: made.sourceId,
    instanceKey,
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  await runClockStep(
    tx,
    {
      ref: d.member,
      lifecycle,
      emitted: [event],
      entered: null,
      decisionFacts: facts,
      now: run.now,
    },
    run.signal,
  )
  await afterCaseEvents(tx, d.member, [event], null, run.signal, run.now)
  await refreshDisclosure(tx, d.member, run.now, run.signal)
}

async function deliverToMembers(tx: Tx, deliveries: Delivery[], run: Run): Promise<void> {
  const chosen: Delivery[] = []
  for (const d of deliveries) if (await qualifies(tx, d, run)) chosen.push(d)
  for (const d of chosen.sort(byMemberId)) {
    await lockVestingPartners(tx, d.member)
    await lockCaseRow(tx, d.member)
    if (await qualifies(tx, d, run)) await deliverOne(tx, d, run)
  }
}

async function deliveredSources(tx: Tx, member: CaseRef): Promise<Set<string>> {
  const rows = await tx
    .select({ from: caseEvents.deliveredFrom })
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.caseKind, member.kind),
        eq(caseEvents.caseId, member.id),
        isNotNull(caseEvents.deliveredFrom),
      ),
    )
  return new Set(rows.flatMap((r) => (r.from === null ? [] : [r.from])))
}

interface Incoming {
  link: CaseLinkRow
  kind: Delivering
}

async function deliverPending(
  tx: Tx,
  member: CaseRef,
  incoming: Incoming[],
  run: Run,
): Promise<void> {
  const done = await deliveredSources(tx, member)
  for (const { link, kind } of incoming) {
    const from: CaseRef = { kind: link.fromKind, id: link.fromId }
    for (const source of await liveSourceEvents(tx, from)) {
      if (!kind.delivers.events.includes(source.key)) continue
      if (done.has(await originOf(tx, source))) continue
      const d = { member, link, kind, from, source }
      if (await qualifies(tx, d, run)) await deliverOne(tx, d, run)
    }
  }
}

function incomingOf(links: CaseLinkRow[], ref: CaseRef, kinds: Map<string, Delivering>) {
  return links.flatMap((link): Incoming[] => {
    const kind = kinds.get(link.linkKind)
    return kind !== undefined && link.endedOn === null && isTo(link, ref) ? [{ link, kind }] : []
  })
}

function outgoingDeliveries(
  links: CaseLinkRow[],
  from: CaseRef,
  kinds: Map<string, Delivering>,
  source: CaseEventRow,
): Delivery[] {
  return links.flatMap((link): Delivery[] => {
    const kind = kinds.get(link.linkKind)
    if (kind === undefined || link.endedOn !== null || !isFrom(link, from)) return []
    if (!kind.delivers.events.includes(source.key)) return []
    return [{ member: { kind: link.toKind, id: link.toId }, link, kind, from, source }]
  })
}

async function deliverFrom(
  tx: Tx,
  ref: CaseRef,
  events: readonly CaseEventRow[],
  run: Run,
): Promise<void> {
  const kinds = deliveringKinds()
  if (kinds.size === 0) return
  const links = await linksOf(tx, ref)
  for (const source of events) {
    const deliveries = outgoingDeliveries(links, ref, kinds, source)
    if (deliveries.length > 0) await deliverToMembers(tx, deliveries, run)
  }
  const incoming = incomingOf(links, ref, kinds)
  if (incoming.length > 0) await deliverPending(tx, ref, incoming, run)
}

export function deliverAfterEvents(
  tx: Tx,
  ref: CaseRef,
  events: readonly CaseEventRow[],
  _entered: StateCategory | null,
  signal: AbortSignal,
  now: Date,
): Promise<void> {
  return deliverFrom(tx, ref, events, { signal, now })
}

export async function deliverToLateMember(
  tx: Tx,
  member: CaseRef,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<void> {
  const kinds = deliveringKinds()
  if (kinds.size === 0) return
  await lockClosuresShared(tx)
  await lockVestingPartners(tx, member)
  await lockCaseRow(tx, member)
  const incoming = incomingOf(await linksOf(tx, member), member, kinds)
  if (incoming.length > 0) await deliverPending(tx, member, incoming, { signal, now })
}
