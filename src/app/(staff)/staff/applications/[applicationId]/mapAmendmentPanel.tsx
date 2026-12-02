import type { MapAmendmentPanelData } from '@/features/mapAmendments/panelView'
import { ForwardForm, RecommendationForm } from './mapAmendmentForms'

export function MapAmendmentPanel({ data }: { data: MapAmendmentPanelData | null }) {
  if (data === null) return null
  return (
    <section aria-label="Map amendment" id="map-amendment">
      <h2>Map amendment</h2>
      <p>{data.recommendationText ?? 'The commission has not made its recommendation.'}</p>
      {data.canRecord && data.offersRecommendation ? <RecommendationForm data={data} /> : null}
      {data.canRecord && data.offersForward ? (
        <ForwardForm applicationId={data.applicationId} />
      ) : null}
    </section>
  )
}
