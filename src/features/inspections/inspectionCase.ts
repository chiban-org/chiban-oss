import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle, LinkKind } from '@/features/packs/schema'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'

const UNOPENED_ROW_VERSION = 0

export function inspectionLifecycleOf(pack: Pack = loadPack()): Lifecycle {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'inspection')
  const key = declared[0]?.key
  const latest = declared
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
  if (latest === null) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no inspection lifecycle')
  }
  return latest
}

export function inspectionLinkKindOf(pack: Pack = loadPack()): LinkKind {
  const kind = (pack.linkKinds ?? []).find(
    (k) => shapeOf(k) === 'child' && k.from === 'inspection' && k.to === 'application',
  )
  if (kind === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no inspection link')
  }
  return kind
}

export function pinnedInspectionColumns(): {
  state: string
  stateCategory: StateCategory
  lifecycleKey: string
  lifecycleVersion: number
  rowVersion: number
} {
  const lifecycle = inspectionLifecycleOf()
  return {
    state: PRE_FILING_STATE,
    stateCategory: 'intake',
    lifecycleKey: lifecycle.key,
    lifecycleVersion: lifecycle.version,
    rowVersion: UNOPENED_ROW_VERSION,
  }
}

export async function openInspectionCase(
  tx: Tx,
  actor: AnyActor,
  input: { inspectionId: string; applicationId: string; onDate: CivilDate; now: Date },
  signal: AbortSignal,
): Promise<void> {
  const ref: CaseRef = { kind: 'inspection', id: input.inspectionId }
  await linkCases(tx, {
    linkKind: inspectionLinkKindOf().key,
    from: ref,
    to: { kind: 'application', id: input.applicationId },
    targetTransitionId: null,
    createdOn: input.onDate,
  })
  const opened = await openCase(
    tx,
    actor,
    { case: ref, onDate: input.onDate, expectedRowVersion: UNOPENED_ROW_VERSION },
    signal,
    input.now,
  )
  if (!opened.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A new inspection did not open', {
      inspectionId: input.inspectionId,
      error: opened.error,
    })
  }
}
