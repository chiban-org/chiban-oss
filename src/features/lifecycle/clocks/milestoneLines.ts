import { type CivilDate, parseCivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface Milestone {
  key: string
  label: string
  dueOn: CivilDate
}

export type MilestoneError = 'line_malformed' | 'duplicate_key'

const KEY = /^[a-z][a-z0-9_]*$/

function lineOf(line: string): Milestone | null {
  const parts = line.split('|').map((p) => p.trim())
  if (parts.length !== 3) return null
  const [key = '', label = '', date = ''] = parts
  const due = parseCivilDate(date)
  if (!KEY.test(key) || label === '' || !due.ok) return null
  return { key, label, dueOn: due.value }
}

export function milestoneLines(text: string): Result<Milestone[], MilestoneError> {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
  const out: Milestone[] = []
  for (const line of lines) {
    const milestone = lineOf(line)
    if (milestone === null) return err('line_malformed')
    if (out.some((m) => m.key === milestone.key)) return err('duplicate_key')
    out.push(milestone)
  }
  return ok(out)
}
