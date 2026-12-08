export const PARTICIPATION_MODES = ['oral', 'written'] as const
export type ParticipationMode = (typeof PARTICIPATION_MODES)[number]

export interface ParticipantLine {
  name: string
  address: string | null
  mode: ParticipationMode | null
  on: string | null
}

export type ParsedParticipants =
  | { ok: true; value: ParticipantLine[] }
  | { ok: false; error: 'participant_line_invalid' }

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function isCalendarDate(text: string): boolean {
  const match = DATE.exec(text)
  if (match === null) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function modeOf(text: string): ParticipationMode | null {
  const lower = text.toLowerCase()
  return PARTICIPATION_MODES.find((m) => m === lower) ?? null
}

function lineOf(raw: string): ParticipantLine | null {
  const parts = raw.split('|').map((p) => p.trim())
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => p === '')) return null
  const last = parts.at(-1) ?? ''
  const mode = modeOf(last)
  const on = isCalendarDate(last) ? last : null
  if (mode === null && on === null) return null
  return {
    name: parts[0] ?? '',
    address: parts.length === 3 ? (parts[1] ?? null) : null,
    mode,
    on,
  }
}

export function participantLines(text: string | undefined): ParsedParticipants {
  const lines: ParticipantLine[] = []
  for (const raw of (text ?? '').split('\n')) {
    if (raw.trim() === '') continue
    const line = lineOf(raw)
    if (line === null) return { ok: false, error: 'participant_line_invalid' }
    lines.push(line)
  }
  return { ok: true, value: lines }
}

export function sameParticipant(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase('en-US') === b.trim().toLocaleLowerCase('en-US')
}
