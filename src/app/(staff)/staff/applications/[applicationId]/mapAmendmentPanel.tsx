import type { MapAmendmentPanelData } from '@/features/mapAmendments/panelView'
import { formatCivilDate } from '@/lib/formatDate'
import { CouncilNoticeSection } from './councilNoticeSection'
import { LegislativeActionForm } from './mapAmendmentActionForm'
import {
  CouncilHearingForm,
  ScheduledCouncilHearing,
  TransmittalForm,
} from './mapAmendmentCouncilForms'
import { CourtRulingForms } from './mapAmendmentCourtForm'
import { ForwardForm, PropertyLocationForm, RecommendationForm } from './mapAmendmentForms'
import { ReviewRequestForm } from './mapAmendmentReviewForm'

function CouncilSection({ data }: { data: MapAmendmentPanelData }) {
  const { council } = data
  return (
    <>
      {council.transmittalText === null ? null : <p>{council.transmittalText}</p>}
      {council.hearings.length === 0 ? null : (
        <ul>
          {council.hearings.map((h) => (
            <li key={h.id}>{h.text}</li>
          ))}
        </ul>
      )}
      {data.canRecord && council.offersTransmittal ? (
        <TransmittalForm applicationId={data.applicationId} today={data.today} />
      ) : null}
      {data.canRecord && council.offersHearing ? (
        <CouncilHearingForm applicationId={data.applicationId} />
      ) : null}
      {council.actionText === null ? null : <p>{council.actionText}</p>}
      {data.canRecord && council.offersAction ? (
        <LegislativeActionForm
          applicationId={data.applicationId}
          hearings={council.hearings.filter((h) => !h.scheduled)}
          today={data.today}
        />
      ) : null}
      {data.canRecord && council.lateVoteBy !== null ? (
        <details>
          <summary>{`Record a council vote taken on or before ${formatCivilDate(council.lateVoteBy)}`}</summary>
          <LegislativeActionForm
            applicationId={data.applicationId}
            hearings={council.hearings.filter((h) => !h.scheduled)}
            today={data.today}
          />
        </details>
      ) : null}
      {data.canRecord
        ? council.hearings
            .filter((h) => h.scheduled)
            .map((h) => <ScheduledCouncilHearing key={h.id} hearing={h} today={data.today} />)
        : null}
    </>
  )
}

export function MapAmendmentPanel({ data }: { data: MapAmendmentPanelData | null }) {
  if (data === null) return null
  return (
    <section aria-label="Map amendment" id="map-amendment">
      <h2>Map amendment</h2>
      <p>{data.recommendationText ?? 'The commission has not made its recommendation.'}</p>
      <p>
        {data.locationText === null
          ? 'No property location is recorded for the notices yet.'
          : `Property location for the notices: ${data.locationText}.`}
      </p>
      {data.canRecord ? <PropertyLocationForm applicationId={data.applicationId} /> : null}
      {data.canRecord && data.offersRecommendation ? <RecommendationForm data={data} /> : null}
      {data.canRecord && data.offersForward ? (
        <ForwardForm applicationId={data.applicationId} />
      ) : null}
      {data.review.text === null ? null : <p>{data.review.text}</p>}
      {data.canRecord && data.review.offersRequest ? (
        <ReviewRequestForm applicationId={data.applicationId} today={data.today} />
      ) : null}
      <CouncilSection data={data} />
      {data.canRecord ? <CourtRulingForms court={data.court} today={data.today} /> : null}
      <CouncilNoticeSection
        notices={data.councilNotices}
        canRecord={data.canRecord}
        today={data.today}
      />
    </section>
  )
}
