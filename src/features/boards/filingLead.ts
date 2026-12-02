import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { getBoardSettings } from '@/features/boards/boardSettings'
import { nextRegularMeetingOfBoard } from '@/features/boards/calendar'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { resolveClockLength } from '@/features/clocks/startClocks'
import { effectiveBindings } from '@/features/config/bindings'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles, requireRuleRole } from '@/features/packs/roles'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'

export function filingLeadRule() {
  const rule = ruleByKey(loadPack(), requireRuleRole('filingLead'))
  if (rule.kind !== 'clock' || !('value' in rule.length)) {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'The filing lead rule must be a plain clock', {
      key: rule.key,
    })
  }
  return { rule, packDays: rule.length.value }
}

export interface FilingLead {
  leadDays: number
  lastFilingDay: (meetingDate: CivilDate) => CivilDate
}

export async function filingLeadFor(
  db: DbOrTx,
  app: ApplicationContext,
  boardId: string,
  signal: AbortSignal,
): Promise<FilingLead | null> {
  const leadKey = packRoles().rules.filingLead
  if (leadKey === null || !effectiveBindings(app.typeBody, loadPack()).includes(leadKey))
    return null
  const { rule } = filingLeadRule()
  const settings = await getBoardSettings(db, signal)
  const facts = await factsWithDeterminations(db, app.id, app.facts)
  const resolved = await resolveClockLength(db, rule, facts, loadPack(), signal)
  const leadDays =
    settings.boards.find((b) => b.boardId === boardId)?.filingLeadDays ?? resolved.value
  const length = { unit: resolved.unit, value: leadDays }
  const calendar = await loadTownCalendar(db, signal)
  return {
    leadDays,
    lastFilingDay: (meetingDate) => computeRuleDue(rule, length, meetingDate, calendar).due,
  }
}

export function filedInTime(
  lead: FilingLead | null,
  receivedDate: CivilDate | null,
  meetingDate: CivilDate,
): boolean {
  if (lead === null || receivedDate === null) return true
  return compareCivil(receivedDate, lead.lastFilingDay(meetingDate)) <= 0
}

export async function earliestAcceptingMeeting(
  db: DbOrTx,
  input: { boardId: string; lead: FilingLead; receivedDate: CivilDate },
  signal: AbortSignal,
): Promise<CivilDate | null> {
  const { boardId, lead, receivedDate } = input
  let from = addDays(receivedDate, lead.leadDays)
  for (;;) {
    const meeting = await nextRegularMeetingOfBoard(db, boardId, from, signal)
    if (meeting === null || filedInTime(lead, receivedDate, meeting)) return meeting
    from = addDays(meeting, 1)
  }
}
