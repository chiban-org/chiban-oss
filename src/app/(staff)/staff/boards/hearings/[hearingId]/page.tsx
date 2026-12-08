import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { RecordLayout } from '@/components/layout/RecordLayout'
import { StatusChip } from '@/components/StatusChip'
import { NoPermission } from '@/components/staff/NoPermission'
import { hasCapability } from '@/features/authz/capabilities'
import { boardVoteChoices } from '@/features/decisions/voteChoices'
import type { Status } from '@/features/design/tokens'
import { loadHearingView } from '@/features/hearings/views'
import { townToday } from '@/features/town/today'
import { requireStaffContext } from '@/server/requireStaff'
import { isUuid } from '@/utils/uuid'
import { HearingRail } from './HearingRail'
import { NoticeSection } from './NoticeSection'
import { RecordDecisionSection } from './RecordDecisionSection'

export const metadata: Metadata = { title: 'Hearing' }

export const dynamic = 'force-dynamic'

const STATUS_CHIP: Record<string, Status> = {
  scheduled: 'neutral',
  held: 'passed',
  continued: 'neutral',
  cancelled: 'neutral',
}

export default async function HearingPage({ params }: { params: Promise<{ hearingId: string }> }) {
  const { hearingId } = await params
  const ctx = await requireStaffContext()
  if (!(await hasCapability(ctx.db, ctx.actor.userId, 'board.record', ctx.signal))) {
    return <NoPermission title="Hearing" action="work with hearings" />
  }
  if (!isUuid(hearingId)) notFound()
  const view = await loadHearingView(ctx.db, ctx.actor, hearingId, ctx.signal)
  if (view === null) notFound()
  const today = await townToday(ctx.db, new Date(), ctx.signal)
  const choice = view.decisionChoices[0]
  const vote =
    choice === undefined
      ? undefined
      : await boardVoteChoices(ctx.db, choice.applicationId, ctx.signal)
  return (
    <main>
      <PageHeader
        kicker={`${view.boardName}, ${view.meetingText}`}
        title={view.subject}
        status={
          <StatusChip status={STATUS_CHIP[view.status] ?? 'neutral'} label={view.statusText} />
        }
      />
      <RecordLayout rail={<HearingRail view={view} today={today} />}>
        <NoticeSection view={view} today={today} />
        {view.status === 'held' && view.decisionChoices.length > 0 ? (
          <RecordDecisionSection
            view={view}
            today={today}
            {...(vote === undefined ? {} : { vote })}
          />
        ) : null}
      </RecordLayout>
    </main>
  )
}
