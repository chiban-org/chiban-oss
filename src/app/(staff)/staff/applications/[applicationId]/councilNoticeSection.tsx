import {
  ProofForm,
  SignContinuityForms,
} from '@/app/(staff)/staff/boards/hearings/[hearingId]/NoticeSection'
import { NEW_TAB } from '@/components/newTab'
import { NoticeChecklist } from '@/components/notices/NoticeChecklist'
import type { CouncilHearingNotices } from '@/features/hearings/legislativeHearingNotices'

export function CouncilNoticeSection({
  notices,
  canRecord,
  today,
}: {
  notices: readonly CouncilHearingNotices[]
  canRecord: boolean
  today: string
}) {
  return (
    <>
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
    </>
  )
}
