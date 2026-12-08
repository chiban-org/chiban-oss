import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { applicationParcels, caseHolds, parcelRecordLinks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { reachingHoldKinds } from '@/features/lifecycle/vocabulary/ruleReach/reachRules'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { findActiveHold, type HoldRow, placeHold, releaseHold } from './caseHolds'

export async function parcelsOfCase(db: DbOrTx, ref: CaseRef): Promise<string[]> {
  const linked = await db
    .select({ parcelId: parcelRecordLinks.parcelId })
    .from(parcelRecordLinks)
    .where(
      and(
        eq(parcelRecordLinks.recordKind, ref.kind),
        eq(parcelRecordLinks.recordId, ref.id),
        eq(parcelRecordLinks.status, 'linked'),
      ),
    )
  const listed =
    ref.kind === 'application'
      ? await db
          .select({ parcelId: applicationParcels.parcelId })
          .from(applicationParcels)
          .where(eq(applicationParcels.applicationId, ref.id))
      : []
  const ids = [...linked, ...listed].flatMap((r) => (r.parcelId === null ? [] : [r.parcelId]))
  return [...new Set(ids)].sort()
}

async function openedOn(tx: Tx, ref: CaseRef): Promise<CivilDate | null> {
  const received = (await caseEventsFor(tx, ref)).filter((e) => e.key === 'received').at(-1)
  return received?.effectiveOn ?? null
}

async function originalHolds(tx: Tx, holdKinds: string[]): Promise<HoldRow[]> {
  return await tx
    .select()
    .from(caseHolds)
    .where(
      and(
        inArray(caseHolds.holdKind, holdKinds),
        isNull(caseHolds.releasedOn),
        eq(caseHolds.sourceKind, caseHolds.caseKind),
        eq(caseHolds.sourceId, caseHolds.caseId),
      ),
    )
    .orderBy(asc(caseHolds.caseKind), asc(caseHolds.caseId), asc(caseHolds.id))
}

function laterOf(first: CivilDate, second: CivilDate): CivilDate {
  return compareCivil(first, second) === -1 ? second : first
}

export async function placeParcelReach(tx: Tx, ref: CaseRef, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const kinds = reachingHoldKinds(loadPack().holdKinds, ref.kind).map((k) => k.key)
  if (kinds.length === 0) return
  const parcels = new Set(await parcelsOfCase(tx, ref))
  const opened = await openedOn(tx, ref)
  if (parcels.size === 0 || opened === null) return
  for (const original of await originalHolds(tx, kinds)) {
    const holder: CaseRef = { kind: original.caseKind, id: original.caseId }
    if (holder.kind === ref.kind && holder.id === ref.id) continue
    const shared = (await parcelsOfCase(tx, holder)).some((p) => parcels.has(p))
    if (!shared) continue
    const placed = await placeHold(
      tx,
      {
        case: ref,
        holdKind: original.holdKind,
        source: holder,
        placedOn: laterOf(opened, original.placedOn as CivilDate),
        byTransitionId: null,
      },
      signal,
    )
    if (!placed.ok && placed.error === 'hold_effect_failed') {
      throw new AppError(ErrorIds.DB_INVARIANT, 'A hold reaching a later case could not run', {
        holdId: original.id,
        caseKind: ref.kind,
        caseId: ref.id,
      })
    }
  }
}

export interface ReachedRelease {
  source: CaseRef
  holdKind: string
  releasedOn: CivilDate
  byTransitionId: string | null
  actor: AnyActor
  now: Date
}

async function reachedCases(tx: Tx, input: ReachedRelease): Promise<CaseRef[]> {
  return await tx
    .selectDistinct({ kind: caseHolds.caseKind, id: caseHolds.caseId })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.holdKind, input.holdKind),
        eq(caseHolds.sourceKind, input.source.kind),
        eq(caseHolds.sourceId, input.source.id),
        isNull(caseHolds.releasedOn),
        or(ne(caseHolds.caseKind, input.source.kind), ne(caseHolds.caseId, input.source.id)),
      ),
    )
    .orderBy(asc(caseHolds.caseKind), asc(caseHolds.caseId))
}

export async function releaseReachedHolds(
  tx: Tx,
  input: ReachedRelease,
  signal: AbortSignal,
): Promise<boolean> {
  signal.throwIfAborted()
  for (const reached of await reachedCases(tx, input)) {
    await lockCaseRow(tx, reached)
    const hold = await findActiveHold(tx, {
      case: reached,
      holdKind: input.holdKind,
      source: input.source,
    })
    if (hold === null) continue
    const released = await releaseHold(
      tx,
      { holdId: hold.id, releasedOn: input.releasedOn, byTransitionId: input.byTransitionId },
      input.actor,
      signal,
    )
    if (!released.ok && released.error !== 'not_active') return false
    await refreshDisclosure(tx, reached, input.now, signal)
  }
  return true
}
