import { z } from 'zod'
import { type CivilDate, daysBetween, parseCivilDate } from '@/types/civilDate'

const days = z.number().int().min(0)

export const NOTICE_VOCABULARY_PARAMS = {
  publications: z
    .strictObject({
      count: z.number().int().min(1),
      minDaysApart: days,
      lastAtLeastDaysBefore: z.strictObject({ event: z.string().min(1), days }).optional(),
    })
    .optional(),
  postIssuance: z.strictObject({ after: z.string().min(1), withinDays: days }).optional(),
}

const NoticeVocabularySchema = z.object(NOTICE_VOCABULARY_PARAMS)
export type NoticeVocabulary = z.infer<typeof NoticeVocabularySchema>

export type EventDates = Readonly<Record<string, CivilDate>>

function publicationDates(text: string): CivilDate[] | null {
  const dates: CivilDate[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    const parsed = parseCivilDate(line.trim())
    if (!parsed.ok) return null
    dates.push(parsed.value)
  }
  return dates
}

type Publications = NonNullable<NoticeVocabulary['publications']>

function publicationProblem(rule: Publications, text: unknown, events: EventDates) {
  const dates = publicationDates(typeof text === 'string' ? text : '')
  if (dates === null) return 'publication_date_invalid'
  if (dates.length !== rule.count) return 'publications_count'
  const close = dates.some(
    (on, i) => i > 0 && daysBetween(dates[i - 1] ?? on, on) < rule.minDaysApart,
  )
  if (close) return 'publications_too_close'
  const before = rule.lastAtLeastDaysBefore
  const eventOn = before === undefined ? undefined : events[before.event]
  const last = dates.at(-1)
  if (before === undefined || eventOn === undefined || last === undefined) return null
  return daysBetween(last, eventOn) < before.days ? 'publication_too_late' : null
}

function postingProblem(
  rule: NonNullable<NoticeVocabulary['postIssuance']>,
  given: unknown,
  events: EventDates,
) {
  const after = events[rule.after]
  if (after === undefined || typeof given !== 'string') return 'posting_outside_window'
  const gap = daysBetween(after, given as CivilDate)
  return gap < 0 || gap > rule.withinDays ? 'posting_outside_window' : null
}

export function noticeProblem(
  params: NoticeVocabulary,
  payload: Readonly<Record<string, unknown>>,
  eventDates: EventDates,
): string | null {
  if (params.publications !== undefined) {
    const problem = publicationProblem(params.publications, payload.published_on, eventDates)
    if (problem !== null) return problem
  }
  return params.postIssuance === undefined
    ? null
    : postingProblem(params.postIssuance, payload.given_on, eventDates)
}

export function noticeEvents(params: NoticeVocabulary): string[] {
  return [
    ...(params.publications?.lastAtLeastDaysBefore === undefined
      ? []
      : [params.publications.lastAtLeastDaysBefore.event]),
    ...(params.postIssuance === undefined ? [] : [params.postIssuance.after]),
  ]
}

export const NOTICE_COPY = {
  publication_date_invalid: 'Enter each publication date on its own line as YYYY-MM-DD.',
  publications_count: 'Enter the number of publication dates the notice needs.',
  publications_too_close: 'The publications are too close together, or not in date order.',
  publication_too_late: 'The last publication is too close to the date it gives notice of.',
  posting_outside_window: 'The notice was not posted within the time allowed after issuance.',
} as const
