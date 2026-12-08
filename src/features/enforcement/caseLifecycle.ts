import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { enforcementCases } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { openCase as openRunnerCase } from '@/features/lifecycle/runner/openCase'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export function enforcementCaseLifecycle(pack: Pack = loadPack()): Lifecycle {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'enforcement_case')
  const key = declared[0]?.key
  const latest = declared
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
  if (latest === null) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no enforcement case lifecycle')
  }
  return latest
}

interface PinnedRow {
  state: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

export function offersPurpose(row: PinnedRow, purpose: MovePurpose): boolean {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return false
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return lifecycle.transitions.some(
    (t) => t.purpose === purpose && [t.from].flat().includes(row.state),
  )
}

export type NewCaseValues = Omit<
  typeof enforcementCases.$inferInsert,
  'status' | 'state' | 'stateCategory' | 'lifecycleKey' | 'lifecycleVersion' | 'rowVersion'
>

export async function openPinnedCase(
  tx: Tx,
  actor: AnyActor,
  values: NewCaseValues,
  signal: AbortSignal,
  now: Date,
): Promise<string> {
  const lifecycle = enforcementCaseLifecycle()
  const [row] = await tx
    .insert(enforcementCases)
    .values({
      ...values,
      state: PRE_FILING_STATE,
      stateCategory: 'intake',
      lifecycleKey: lifecycle.key,
      lifecycleVersion: lifecycle.version,
      rowVersion: 0,
    })
    .returning({ id: enforcementCases.id })
  const ref: CaseRef = { kind: 'enforcement_case', id: row?.id ?? '' }
  const opened = await openRunnerCase(
    tx,
    actor,
    { case: ref, onDate: values.openedOn as CivilDate, expectedRowVersion: 0 },
    signal,
    now,
  )
  if (!opened.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The enforcement case could not be opened', {
      error: opened.error,
    })
  }
  return ref.id
}

export async function nowAfterLastMove(
  tx: Tx,
  caseId: string,
  now: Date,
  signal: AbortSignal,
): Promise<Date> {
  const today = await townToday(tx, now, signal)
  const moved = (await caseTransitionsFor(tx, { kind: 'enforcement_case', id: caseId }))
    .filter((t) => t.supersededBy === null)
    .map((t) => t.effectiveOn as CivilDate)
  const latest = moved.reduce<CivilDate | null>(
    (best, on) => (best === null || compareCivil(on, best) === 1 ? on : best),
    null,
  )
  if (latest === null || compareCivil(latest, today) !== 1) return now
  return new Date(`${latest}T16:00:00Z`)
}

export function purposesOffered(row: PinnedRow): MovePurpose[] {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return []
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return lifecycle.transitions.flatMap((t) =>
    t.purpose !== undefined && [t.from].flat().includes(row.state) ? [t.purpose] : [],
  )
}

export function statesOffering(purpose: MovePurpose, pack: Pack = loadPack()): string[] {
  const states = (pack.lifecycles ?? [])
    .filter((l) => l.caseKind === 'enforcement_case')
    .flatMap((l) =>
      l.transitions.filter((t) => t.purpose === purpose).flatMap((t) => [t.from].flat()),
    )
  return [...new Set(states)].sort()
}
