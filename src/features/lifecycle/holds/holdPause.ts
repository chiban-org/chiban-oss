import { addDays, type CivilDate, compareCivil, daysBetween } from '@/types/civilDate'

export interface PauseSpan {
  from: CivilDate
  to: CivilDate
}

export interface PauseRow {
  pausedOn: CivilDate
  resumedOn: CivilDate | null
}

export function unionDays(spans: readonly PauseSpan[]): number {
  const ordered = [...spans].sort((a, b) => compareCivil(a.from, b.from))
  let total = 0
  let cursor: CivilDate | null = null
  for (const span of ordered) {
    const from: CivilDate =
      cursor !== null && compareCivil(cursor, span.from) === 1 ? cursor : span.from
    if (compareCivil(span.to, from) === 1) total += daysBetween(from, span.to)
    if (cursor === null || compareCivil(span.to, cursor) === 1) cursor = span.to
  }
  return total
}

export function lastEpisode(rows: readonly PauseRow[]): PauseSpan[] {
  const ordered = [...rows]
    .filter((r): r is PauseRow & { resumedOn: CivilDate } => r.resumedOn !== null)
    .sort((a, b) => compareCivil(a.pausedOn, b.pausedOn))
  let episode: PauseSpan[] = []
  let reach: CivilDate | null = null
  for (const row of ordered) {
    const separate = reach !== null && compareCivil(row.pausedOn, reach) !== -1
    if (separate) episode = []
    episode.push({ from: row.pausedOn, to: row.resumedOn })
    if (reach === null || separate || compareCivil(row.resumedOn, reach) === 1)
      reach = row.resumedOn
  }
  return episode
}

export function resumedDue(
  currentDue: CivilDate,
  rows: readonly PauseRow[],
): { days: number; newDue: CivilDate } {
  const days = unionDays(lastEpisode(rows))
  return { days, newDue: addDays(currentDue, days) }
}
