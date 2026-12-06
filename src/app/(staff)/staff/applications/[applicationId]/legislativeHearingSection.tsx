import {
  ProofForm,
  SignContinuityForms,
} from '@/app/(staff)/staff/boards/hearings/[hearingId]/NoticeSection'
import { NEW_TAB } from '@/components/newTab'
import { NoticeChecklist } from '@/components/notices/NoticeChecklist'
import type { LegislativeHearingLine } from '@/features/hearings/legislativeHearingLines'
import type { CouncilHearingNotices } from '@/features/hearings/legislativeHearingNotices'
import { CouncilHearingForm, ScheduledCouncilHearing } from './legislativeHearingForms'

export function LegislativeHearingSection({
  applicationId,
  hearings,
  notices,
  canRecord,
  offersHearing,
  today,
}: {
  applicationId: string
  hearings: readonly LegislativeHearingLine[]
  notices: readonly CouncilHearingNotices[]
  canRecord: boolean
  offersHearing: boolean
  today: string
}) {
  return (
    <section aria-label="Council hearing" id="council-hearing">
      <h2>Council hearing</h2>
      {hearings.length === 0 ? null : (
        <ul>
          {hearings.map((h) => (
            <li key={h.id}>{h.text}</li>
          ))}
        </ul>
      )}
      {canRecord && offersHearing && !hearings.some((h) => h.scheduled) ? (
        <CouncilHearingForm applicationId={applicationId} />
      ) : null}
      {canRecord
        ? hearings
            .filter((h) => h.scheduled)
            .map((h) => <ScheduledCouncilHearing key={h.id} hearing={h} today={today} />)
        : null}
      {notices.map((n) => (
        <section key={n.legislativeHearingId} aria-label={n.title}>
          <h3>{n.title}</h3>
          <NoticeChecklist
            items={n.work.checklist}
            noticedOn={null}
            noneRequired={n.work.noticesNotRequired}
          />
          <p>
            <a
              {...NEW_TAB}
              href={`/staff/applications/${n.work.applicationId}/council-hearings/${n.legislativeHearingId}/letters`}
            >
              Print the notice letters
            </a>
          </p>
          {canRecord && n.scheduled ? <ProofForm view={n.work} today={today} /> : null}
          {canRecord ? <SignContinuityForms view={n.work} today={today} /> : null}
        </section>
      ))}
    </section>
  )
}
