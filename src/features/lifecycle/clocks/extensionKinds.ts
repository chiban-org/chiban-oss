import { MAX_ADJUSTMENT_DAYS } from '@/features/clocks/adjustmentKinds'
import { stepBusinessDays } from '@/features/clocks/computeDue'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { CountingPolicy } from '@/features/packs/schema'
import type { ExtensionKind } from '@/features/packs/schema/vocabulary/clockExtensions'
import { addDays, type CivilDate } from '@/types/civilDate'

export type ExtensionKindProblem = 'extension_actor_refused' | 'extension_cap_exceeded'

export interface PriorExtension {
  kind: string
  days: number
}

function capExceeded(kind: ExtensionKind, same: readonly PriorExtension[], days: number): boolean {
  const cap = kind.cap
  if (days > MAX_ADJUSTMENT_DAYS) return true
  if (cap === undefined) return false
  const total = same.reduce((sum, p) => sum + p.days, 0) + days
  return (
    (cap.perExtensionDays !== undefined && days > cap.perExtensionDays) ||
    (cap.count !== undefined && same.length + 1 > cap.count) ||
    (cap.totalDays !== undefined && total > cap.totalDays)
  )
}

export function capProblem(
  kind: ExtensionKind,
  prior: readonly PriorExtension[],
  days: number,
): 'extension_cap_exceeded' | null {
  const same = prior.filter((p) => p.kind === kind.key)
  return capExceeded(kind, same, days) ? 'extension_cap_exceeded' : null
}

export function extensionProblem(
  kind: ExtensionKind,
  prior: readonly PriorExtension[],
  request: { days: number; actor: string },
): ExtensionKindProblem | null {
  if (!kind.actors.includes(request.actor)) return 'extension_actor_refused'
  return capProblem(kind, prior, request.days)
}

export function extendedDue(
  currentDue: CivilDate,
  days: number,
  unit: ExtensionKind['unit'],
  calendar: { counting: CountingPolicy; holidays: HolidayCalendar },
): CivilDate {
  return unit === 'business_days'
    ? stepBusinessDays(currentDue, days, 1, calendar.holidays, calendar.counting)
    : addDays(currentDue, days)
}

export function extensionKindOf(
  rule: { extensionKinds?: readonly ExtensionKind[] },
  key: string,
): ExtensionKind | null {
  return rule.extensionKinds?.find((k) => k.key === key) ?? null
}

export function extensionReason(kind: ExtensionKind): string {
  return kind.label
}

export function extensionDetailOf(kind: ExtensionKind): {
  kind: string
  switchesOffConsequence: boolean
} {
  return { kind: kind.key, switchesOffConsequence: kind.switchesOffConsequence === true }
}

export function deciderActors(
  decidedBy: DeciderRef,
  boardKind: string | null,
  roles: readonly string[],
): string[] {
  if (decidedBy.kind === 'reserved') return [decidedBy.actor]
  if (decidedBy.kind === 'slot') return [decidedBy.slot]
  if (decidedBy.kind === 'body') return boardKind === null ? [] : [boardKind]
  return ['official', ...roles]
}

export function actingAs(kind: ExtensionKind, candidates: readonly string[]): string {
  return candidates.find((c) => kind.actors.includes(c)) ?? candidates[0] ?? ''
}

export function requestedDays(
  params: Readonly<Record<string, unknown>>,
  payload: Readonly<Record<string, unknown>>,
): number | null {
  const raw = typeof params.daysField === 'string' ? payload[params.daysField] : params.days
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : null
}
