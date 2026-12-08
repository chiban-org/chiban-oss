import type { PackManifestData } from '@/features/packs/schema/manifest'
import type { ClockRule } from '@/features/packs/schema/rules'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { unknownPackEvent } from './derivedIssues'

export interface LinkedBound {
  link: string
  event?: string
  clock?: string
  plusDays: number
}

export type BoundKind = 'statutory_floor' | 'statutory_exception'

export interface LinkedCaseFacts {
  link: string
  events: readonly { key: string; seq: number; effectiveOn: CivilDate }[]
  clocks: readonly { ruleKey: string; currentDue: CivilDate | null }[]
}

function linkedDate(bound: LinkedBound, facts: LinkedCaseFacts): CivilDate | null {
  if (bound.event !== undefined) {
    const latest = facts.events
      .filter((e) => e.key === bound.event)
      .sort((a, b) => a.seq - b.seq)
      .at(-1)
    return latest?.effectiveOn ?? null
  }
  return facts.clocks.filter((c) => c.ruleKey === bound.clock).at(-1)?.currentDue ?? null
}

export function linkedBoundDate(
  bound: LinkedBound,
  linked: readonly LinkedCaseFacts[],
  count: (start: CivilDate, days: number) => CivilDate,
  pick: 'latest' | 'earliest',
): CivilDate | null {
  const dates = linked
    .filter((facts) => facts.link === bound.link)
    .map((facts) => linkedDate(bound, facts))
    .filter((date): date is CivilDate => date !== null)
    .map((date) => count(date, bound.plusDays))
    .sort(compareCivil)
  return (pick === 'latest' ? dates.at(-1) : dates[0]) ?? null
}

export function boundedDue(
  currentDue: CivilDate,
  floor: CivilDate | null,
  ceiling: CivilDate | null,
): { due: CivilDate; kind: BoundKind | null } {
  if (floor !== null && compareCivil(currentDue, floor) < 0) {
    return { due: floor, kind: 'statutory_floor' }
  }
  if (ceiling !== null && compareCivil(currentDue, ceiling) > 0) {
    return { due: ceiling, kind: 'statutory_exception' }
  }
  return { due: currentDue, kind: null }
}

function boundedRules(m: PackManifestData): ClockRule[] {
  return m.rules.filter((r): r is ClockRule => r.kind === 'clock' && r.bounds !== undefined)
}

export function boundEvents(m: PackManifestData): string[] {
  return boundedRules(m).flatMap((r) =>
    [r.bounds?.floor?.event, r.bounds?.ceiling?.event].filter((e): e is string => e !== undefined),
  )
}

function oneBoundIssues(m: PackManifestData, rule: ClockRule, side: 'floor' | 'ceiling'): string[] {
  const bound = side === 'floor' ? rule.bounds?.floor : rule.bounds?.ceiling
  if (bound === undefined) return []
  const where = `clock ${rule.key}`
  const issues: string[] = []
  if ((bound.event === undefined) === (bound.clock === undefined)) {
    issues.push(`${where} ${side} names exactly one of event and clock`)
  }
  if (!(m.linkKinds ?? []).some((k) => k.key === bound.link)) {
    issues.push(`${where} is bounded through link ${bound.link}, which the pack does not declare`)
  }
  if (
    bound.clock !== undefined &&
    !m.rules.some((r) => r.kind === 'clock' && r.key === bound.clock)
  ) {
    issues.push(`${where} is bounded by clock ${bound.clock}, which the pack does not declare`)
  }
  if (bound.event !== undefined && unknownPackEvent(m, bound.event)) {
    issues.push(`${where} is bounded by event ${bound.event}, which the pack does not declare`)
  }
  const kind: BoundKind = side === 'floor' ? 'statutory_floor' : 'statutory_exception'
  if (rule.allowedAdjustments !== undefined && !rule.allowedAdjustments.includes(kind)) {
    issues.push(`${where} has a ${side} but does not allow ${kind} adjustments`)
  }
  return issues
}

export function boundIssues(m: PackManifestData): string[] {
  return boundedRules(m).flatMap((r) => [
    ...oneBoundIssues(m, r, 'floor'),
    ...oneBoundIssues(m, r, 'ceiling'),
  ])
}
