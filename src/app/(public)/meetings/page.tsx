import type { Metadata } from 'next'
import { PublicPager } from '@/components/public/PublicPager'
import { db } from '@/db/client'
import { packHasLegislativeBody } from '@/features/boards/legislativeBoard'
import {
  loadPastMeetings,
  loadUpcomingMeetings,
  townClock,
} from '@/features/hearings/publicMeetings'
import { loadPublicHearingNotices } from '@/features/hearings/publicNotices'
import { loadPublicDecisions } from '@/features/hearings/publicRecords'
import { loadPublicLegislativeOutcomes } from '@/features/mapAmendments/legislativeOutcomes'
import { AmendmentSection } from './amendmentSection'
import { HearingNoticeRow } from './noticeSections'
import { DecisionRow, PastRow, UpcomingRow } from './sections'

export const metadata: Metadata = { title: 'Meetings' }

export const dynamic = 'force-dynamic'

const TIMEOUT_MS = 10_000
const PAGE = /^[1-9]\d{0,5}$/

type Param = string | string[] | undefined

interface Props {
  searchParams: Promise<{ past?: Param; decisions?: Param; amendments?: Param }>
}

function pageFrom(value: Param): number {
  return typeof value === 'string' && PAGE.test(value) ? Number(value) : 1
}

function hrefWith(pages: { past: number; decisions: number; amendments: number }): string {
  const params = new URLSearchParams()
  if (pages.past > 1) params.set('past', String(pages.past))
  if (pages.decisions > 1) params.set('decisions', String(pages.decisions))
  if (pages.amendments > 1) params.set('amendments', String(pages.amendments))
  const query = params.toString()
  return query === '' ? '/meetings' : `/meetings?${query}`
}

export default async function PublicMeetingsPage({ searchParams }: Props) {
  const params = await searchParams
  const hasAmendments = packHasLegislativeBody()
  const pages = {
    past: pageFrom(params.past),
    decisions: pageFrom(params.decisions),
    amendments: hasAmendments ? pageFrom(params.amendments) : 1,
  }
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const { today, minute } = await townClock(db, new Date(), signal)
  const [upcoming, notices, past, decisions, amendments] = await Promise.all([
    loadUpcomingMeetings(db, today, signal, minute),
    loadPublicHearingNotices(db, today, signal),
    loadPastMeetings(db, { today, page: pages.past, nowMinute: minute }, signal),
    loadPublicDecisions(db, { page: pages.decisions }, signal),
    hasAmendments ? loadPublicLegislativeOutcomes(db, { page: pages.amendments }, signal) : null,
  ])
  return (
    <main>
      <h1>Meetings</h1>
      <p>
        Town board meetings are open to the public. Agendas, minutes and notices of decision open in
        a new tab.
      </p>
      <section aria-labelledby="upcoming-heading">
        <h2 id="upcoming-heading">Upcoming meetings</h2>
        {upcoming.length === 0 ? <p>No meetings are scheduled yet.</p> : null}
        <ul className="list-none p-0">
          {upcoming.map((m) => (
            <UpcomingRow key={m.meetingId} meeting={m} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="notices-heading">
        <h2 id="notices-heading">Hearing notices</h2>
        {notices.length === 0 ? <p>No hearings are posted right now.</p> : null}
        <ul className="list-none p-0">
          {notices.map((n) => (
            <HearingNoticeRow key={n.hearingId} notice={n} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="past-heading">
        <h2 id="past-heading">Past meetings and minutes</h2>
        {past.meetings.length === 0 ? (
          <p>
            No past agendas or approved meeting minutes are posted yet. Minutes filed with a
            decision are listed under Decisions.
          </p>
        ) : null}
        <ul className="list-none p-0">
          {past.meetings.map((m) => (
            <PastRow key={m.meetingId} meeting={m} />
          ))}
        </ul>
        <PublicPager
          label="Past meeting pages"
          {...past.page}
          hrefFor={(page) => `${hrefWith({ ...pages, past: page })}#past-heading`}
          newer="Newer meetings"
          older="Older meetings"
        />
      </section>
      <section aria-labelledby="decisions-heading">
        <h2 id="decisions-heading">Decisions</h2>
        {decisions.decisions.length === 0 ? <p>No decisions have been filed yet.</p> : null}
        <ul className="list-none p-0">
          {decisions.decisions.map((d) => (
            <DecisionRow key={d.decisionId} decision={d} />
          ))}
        </ul>
        <PublicPager
          label="Decision pages"
          {...decisions.page}
          hrefFor={(page) => `${hrefWith({ ...pages, decisions: page })}#decisions-heading`}
          newer="Newer decisions"
          older="Older decisions"
        />
      </section>
      {amendments === null ? null : (
        <AmendmentSection
          outcomes={amendments.outcomes}
          page={amendments.page}
          hrefFor={(page) => `${hrefWith({ ...pages, amendments: page })}#amendments-heading`}
        />
      )}
    </main>
  )
}
