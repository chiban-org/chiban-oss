import type { PermitReviewPanelData, ReviewHearingView } from '@/features/permitReview/panelData'
import { formatCivilDate } from '@/lib/formatDate'
import { ReviewForms } from './permitReviewForms'
import {
  BoardResultForm,
  NoticeForm,
  RevocationForm,
  ScheduleForm,
} from './permitReviewHearingForms'

const OPEN: readonly string[] = ['running', 'overdue']
const RESULT_TEXT: Readonly<Record<string, string>> = {
  compliant: 'compliant',
  not_compliant: 'not compliant',
  permanently_satisfied: 'conditions permanently satisfied',
}

type Open = NonNullable<PermitReviewPanelData['open']>

function periodText(period: NonNullable<PermitReviewPanelData['period']>): string {
  if (period.status === 'overdue') {
    return `The review was due ${formatCivilDate(period.dueOn)} and is not recorded.`
  }
  return `Next review due ${formatCivilDate(period.dueOn)}.`
}

function noticeText(hearing: ReviewHearingView): string {
  if (hearing.noticeSentOn !== null) {
    return `Landowner notice sent ${formatCivilDate(hearing.noticeSentOn)}.`
  }
  return hearing.noticeDueOn === null
    ? 'Give the landowner notice of the hearing.'
    : `Landowner notice due by ${formatCivilDate(hearing.noticeDueOn)}.`
}

function HearingSection({ data, open }: { data: PermitReviewPanelData; open: Open }) {
  const { hearing } = open
  if (hearing === null) {
    return data.canRecord ? <ScheduleForm data={data} reviewId={open.reviewId} /> : null
  }
  if (hearing.meetingCancelled && hearing.boardDecidedOn === null) {
    return (
      <>
        <p>The meeting for this hearing was cancelled. Schedule the hearing again.</p>
        {data.canRecord ? <ScheduleForm data={data} reviewId={open.reviewId} /> : null}
      </>
    )
  }
  return <ScheduledHearing data={data} reviewId={open.reviewId} hearing={hearing} />
}

function UndecidedHearingForms({ data, reviewId, hearing }: ScheduledProps) {
  return (
    <>
      {data.canRecord && hearing.noticeSentOn === null ? (
        <NoticeForm data={data} reviewId={reviewId} hearing={hearing} />
      ) : null}
      {data.canRecordBoard ? <BoardResultForm data={data} reviewId={reviewId} /> : null}
      {data.canRecord ? (
        <ScheduleForm data={data} reviewId={reviewId} movingFrom={hearing.meetingId} />
      ) : null}
    </>
  )
}

interface ScheduledProps {
  data: PermitReviewPanelData
  reviewId: string
  hearing: ReviewHearingView
}

function ScheduledHearing({ data, reviewId, hearing }: ScheduledProps) {
  const decidedOn = hearing.boardDecidedOn
  return (
    <>
      <p>{`Hearing ${formatCivilDate(hearing.meetingDate)}. ${noticeText(hearing)}`}</p>
      {decidedOn === null ? (
        <UndecidedHearingForms data={data} reviewId={reviewId} hearing={hearing} />
      ) : (
        <p>{`The board authorized revocation on ${formatCivilDate(decidedOn)}.`}</p>
      )}
      {data.canRecord &&
      hearing.authorizesRevocation === true &&
      hearing.officialAction === null ? (
        <RevocationForm data={data} reviewId={reviewId} />
      ) : null}
    </>
  )
}

function OpenReview({ data, open }: { data: PermitReviewPanelData; open: Open }) {
  const delivered =
    open.reportedOn === null ? '' : `, report delivered ${formatCivilDate(open.reportedOn)}`
  return (
    <>
      <p>{`The review on ${formatCivilDate(open.reviewedOn)} found non-compliance${delivered}.`}</p>
      <HearingSection data={data} open={open} />
    </>
  )
}

export function PermitReviewPanel({ data }: { data: PermitReviewPanelData }) {
  const { period, open, satisfied } = data
  const reviewable = data.canRecord && satisfied === null && open === null && period !== null
  return (
    <section aria-label="Annual permit review" id="permit-review">
      <h2>Annual permit review</h2>
      {satisfied === null ? null : (
        <p>{`All conditions permanently satisfied, determined ${formatCivilDate(satisfied.determinedOn)}: ${satisfied.facts}`}</p>
      )}
      {period !== null && satisfied === null && OPEN.includes(period.status) ? (
        <p>{periodText(period)}</p>
      ) : null}
      {reviewable && OPEN.includes(period.status) ? (
        <ReviewForms data={data} clockId={period.clockId} />
      ) : null}
      {open === null ? null : <OpenReview data={data} open={open} />}
      {data.history.length === 0 ? null : (
        <ul>
          {data.history.map((h) => (
            <li key={`${h.reviewedOn}-${h.result}`}>
              {`Reviewed ${formatCivilDate(h.reviewedOn)}: ${RESULT_TEXT[h.result] ?? h.result}.`}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
