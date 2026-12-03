import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { RecordLayout } from '@/components/layout/RecordLayout'
import { splitPanels } from '@/components/layout/splitPanels'
import { StatusChip } from '@/components/StatusChip'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { getMeeting } from '@/features/boards/meetings'
import { loadMeetingMinutes } from '@/features/boards/minutesView'
import { loadPacketPanel, type PacketPanel } from '@/features/boards/packetPanel'
import { loadMeetingView, type MeetingView } from '@/features/hearings/meetingView'
import { requireStaffContext } from '@/server/requireStaff'
import { isUuid } from '@/utils/uuid'
import { AgendaSection } from './AgendaSection'
import { MeetingRail, type PacketStep } from './MeetingRail'
import { MinutesSection } from './MinutesSection'
import { PacketSection } from './PacketSection'

export const dynamic = 'force-dynamic'

function HearingsSection({ view }: { view: MeetingView }) {
  return (
    <section aria-labelledby="hearings">
      <h2 id="hearings">Hearings</h2>
      {view.hearings.length === 0 ? (
        <p>No hearings are scheduled for this meeting.</p>
      ) : (
        <ul className="list-none space-y-2 p-0">
          {view.hearings.map((h) => (
            <li key={h.id}>
              <Link href={`/staff/boards/hearings/${h.id}`}>{h.text}</Link>
              {`. ${h.statusText}.`}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const CITATION_HEARING_STATUS_TEXT = { scheduled: 'Scheduled', held: 'Held' } as const

function CitationHearingsSection({ view }: { view: MeetingView }) {
  return (
    <section aria-labelledby="citation-hearings">
      <h2 id="citation-hearings">Citation hearings</h2>
      <ul className="list-none space-y-2 p-0">
        {view.citationHearings.map((h) => (
          <li key={`${h.caseId}-${h.citationNumber}`}>
            <Link href={`/staff/enforcement/${h.caseId}`}>
              {`Citation ${h.citationNumber}, case ${h.caseNumber}`}
            </Link>
            {`. ${CITATION_HEARING_STATUS_TEXT[h.status]}.`}
          </li>
        ))}
      </ul>
    </section>
  )
}

function packetStepOf(panel: PacketPanel | null): PacketStep {
  if (panel === null || !panel.state.needsWork) return null
  return panel.state.kind === 'changed' ? 'update' : 'prepare'
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ meetingId: string }>
}): Promise<Metadata> {
  const { meetingId } = await params
  const ctx = await requireStaffContext()
  if (!isUuid(meetingId)) return { title: 'Meeting' }
  const view = await loadMeetingView(ctx.db, ctx.actor, meetingId, ctx.signal)
  return { title: view === null ? 'Meeting' : `${view.boardName} meeting, ${view.dateText}` }
}

export default async function MeetingPage({ params }: { params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'board.record', ctx.signal))) {
    return <NoPermission title="Meeting" action="work with meetings" />
  }
  if (!isUuid(meetingId)) notFound()
  const view = await loadMeetingView(ctx.db, ctx.actor, meetingId, ctx.signal)
  if (view === null) notFound()
  const panel = await loadPacketPanel(ctx.db, ctx.actor, meetingId, ctx.signal)
  const minutes = await loadMeetingMinutes(ctx.db, meetingId, ctx.signal)
  const stored = await getMeeting(ctx.db, meetingId, ctx.signal)
  const minutesOpen = !view.cancelled && minutes.held
  const canApprove = await hasCapability(ctx.db, ctx.actor.userId, 'document.publish', ctx.signal)
  const sections = splitPanels([
    { empty: view.hearings.length === 0, node: <HearingsSection key="hearings" view={view} /> },
    {
      empty: false,
      node:
        view.citationHearings.length === 0 ? null : (
          <CitationHearingsSection key="citation-hearings" view={view} />
        ),
    },
    {
      empty: view.agenda === null || view.agenda.items.length === 0,
      node: <AgendaSection key="agenda" view={view} />,
    },
    {
      empty: false,
      node:
        minutes.current === null && !minutesOpen ? null : (
          <MinutesSection
            key="minutes"
            meetingId={meetingId}
            minutes={minutes}
            open={minutesOpen}
            meetingDate={view.meetingDate}
            today={minutes.today}
            canApprove={canApprove}
          />
        ),
    },
    {
      empty: panel?.state.kind === 'no_agenda',
      node: panel === null ? null : <PacketSection key="packet" panel={panel} />,
    },
  ])
  return (
    <main>
      <PageHeader
        kicker={<Link href="/staff/boards/meetings">{`${view.boardName} meeting`}</Link>}
        title={view.dateText}
        status={view.cancelled ? <StatusChip status="neutral" label="Cancelled" /> : undefined}
      />
      <RecordLayout
        rail={
          <MeetingRail
            view={view}
            packetStep={packetStepOf(panel)}
            packetLabel={panel?.state.label ?? null}
            minutes={minutes}
            startsAtMinute={stored?.startsAtMinute ?? null}
          />
        }
        empty={sections.empty}
      >
        {sections.filled}
      </RecordLayout>
    </main>
  )
}
