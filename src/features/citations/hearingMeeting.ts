import type { CitationHearingRow } from '@/db/schema'
import type { CivilDate } from '@/types/civilDate'

interface MeetingPlace {
  meetingDate: string
  startsAtMinute: number
  location: string
}

export function noticeStale(
  hearing: Pick<CitationHearingRow, 'noticeSentOn' | 'noticedStartsAtMinute' | 'noticedLocation'>,
  meeting: Pick<MeetingPlace, 'startsAtMinute' | 'location'>,
): boolean {
  return (
    hearing.noticeSentOn !== null &&
    (hearing.noticedStartsAtMinute !== meeting.startsAtMinute ||
      hearing.noticedLocation !== meeting.location)
  )
}

export function meetingStarted(
  meeting: Pick<MeetingPlace, 'meetingDate' | 'startsAtMinute'>,
  clock: { today: CivilDate; minute: number },
): boolean {
  if (clock.today !== meeting.meetingDate) return clock.today > meeting.meetingDate
  return clock.minute >= meeting.startsAtMinute
}
