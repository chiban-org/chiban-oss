import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/loadContext'
import { placeHold } from '@/features/lifecycle/holds/caseHolds'
import { type MemberView, memberFits } from '@/features/lifecycle/links/memberFilter'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LinkKind } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { linkOnce } from './reachExisting'
import { type StandingReach, standingReaches } from './standingReach'
import { townLinkKinds } from './townReach'

async function lockFiledTownCases(tx: Tx): Promise<CaseRef[]> {
  const rows = await tx.execute<{ id: string }>(
    sql`select id from town_cases where state <> ${PRE_FILING_STATE} order by id for share`,
  )
  return rows.rows.map((r) => ({ kind: 'town_case', id: r.id }))
}

async function classificationOf(tx: Tx, ref: CaseRef, signal: AbortSignal) {
  if (ref.kind !== 'application') return null
  return (await loadApplicationContext(tx, ref.id, signal))?.typeBody.classification ?? null
}

async function viewAtFiling(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<MemberView | null> {
  const row = await loadCaseRow(tx, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return {
    kind: ref.kind,
    classification: await classificationOf(tx, ref, signal),
    category: stateOf(lifecycle, lifecycle.initial).category,
    filedOn: on,
    facts: await loadFactContext(tx, ref, signal),
  }
}

async function holdFromFiling(
  tx: Tx,
  ref: CaseRef,
  reach: StandingReach & { holdKind: string },
  run: { on: CivilDate; signal: AbortSignal },
): Promise<void> {
  const placed = await placeHold(
    tx,
    {
      case: ref,
      holdKind: reach.holdKind,
      source: reach.town,
      placedOn: compareCivil(reach.sourceOn, run.on) === 1 ? reach.sourceOn : run.on,
      byTransitionId: reach.placedBy,
    },
    run.signal,
  )
  if (!placed.ok && placed.error === 'hold_effect_failed') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A town case hold on a new case could not run', {
      town: reach.town.id,
      holdKind: reach.holdKind,
    })
  }
}

export async function reachLaterCase(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const kinds: LinkKind[] = townLinkKinds().filter((k) => k.to === ref.kind)
  if (kinds.length === 0) return
  const towns = await lockFiledTownCases(tx)
  let view: MemberView | null | undefined
  for (const town of towns) {
    for (const reach of await standingReaches(tx, town, kinds)) {
      view ??= await viewAtFiling(tx, ref, on, signal)
      if (view === null) return
      if (!memberFits(view, reach.filter, { sourceOn: reach.sourceOn, linkOn: on })) continue
      await linkOnce(tx, reach.kind, { from: town, to: ref, on })
      if (reach.holdKind !== null) {
        await holdFromFiling(tx, ref, { ...reach, holdKind: reach.holdKind }, { on, signal })
      }
    }
  }
}
