import { ActionForm } from '@/components/ActionForm'
import { AreaField, DateField, SelectField } from '@/components/staff/fields'
import type { PermitReviewPanelData, ReviewHearingView } from '@/features/permitReview/panelData'
import {
  recordReviewBoardResultAction,
  recordReviewHearingNoticeAction,
  recordRevocationDecisionAction,
  scheduleReviewHearingAction,
} from './permitReviewActions'
import { documentChoices, meetingChoices } from './permitReviewForms'

interface ReviewFormProps {
  data: PermitReviewPanelData
  reviewId: string
}

export function ScheduleForm({
  data,
  reviewId,
  movingFrom,
}: ReviewFormProps & { movingFrom?: string }) {
  const options =
    movingFrom === undefined
      ? meetingChoices(data)
      : meetingChoices(data).filter(([id]) => id !== movingFrom)
  return (
    <ActionForm
      action={scheduleReviewHearingAction}
      submitLabel={
        movingFrom === undefined
          ? 'Schedule the review hearing'
          : 'Move the hearing to another meeting'
      }
      className="max-w-md"
    >
      <input type="hidden" name="reviewId" value={reviewId} />
      <SelectField label="Meeting" name="meetingId" required options={options} />
    </ActionForm>
  )
}

export function NoticeForm({
  data,
  reviewId,
  hearing,
}: ReviewFormProps & { hearing: ReviewHearingView }) {
  return (
    <ActionForm
      action={recordReviewHearingNoticeAction}
      submitLabel="Record the landowner notice"
      className="max-w-md"
    >
      <input type="hidden" name="reviewId" value={reviewId} />
      <input type="hidden" name="expectedMeetingId" value={hearing.meetingId} />
      <input type="hidden" name="expectedNoticeClockId" value={hearing.noticeClockId ?? ''} />
      <DateField label="Date the notice was sent" name="sentOn" today={data.today} />
      <SelectField
        label="Notice"
        name="documentId"
        required
        options={documentChoices(data, 'Choose the notice')}
      />
    </ActionForm>
  )
}

function Tick({ name, children }: { name: string; children: string }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" name={name} value="on" />
      {children}
    </label>
  )
}

export function BoardResultForm({ data, reviewId }: ReviewFormProps) {
  return (
    <ActionForm
      action={recordReviewBoardResultAction}
      submitLabel="Record the board's findings"
      variant="outline"
      className="max-w-md"
    >
      <input type="hidden" name="reviewId" value={reviewId} />
      <DateField label="Date of the board's result" name="decidedOn" today={data.today} />
      <Tick name="reportTrue">The board finds the report true</Tick>
      <Tick name="noStepsTaken">The board finds no steps were taken to comply</Tick>
      <Tick name="authorizesRevocation">The board authorizes the official to revoke</Tick>
      <AreaField label="Findings" name="findings" required />
    </ActionForm>
  )
}

const DECISIONS: readonly (readonly [string, string])[] = [
  ['', 'Choose the decision'],
  ['revoke', 'Revoke the permit'],
  ['keep', 'Do not revoke'],
]

export function RevocationForm({ data, reviewId }: ReviewFormProps) {
  return (
    <ActionForm
      action={recordRevocationDecisionAction}
      submitLabel="Record the official's decision"
      variant="outline"
      className="max-w-md"
    >
      <input type="hidden" name="reviewId" value={reviewId} />
      <DateField label="Date of the decision" name="actedOn" today={data.today} />
      <SelectField label="Decision" name="revoke" required options={DECISIONS} />
    </ActionForm>
  )
}
