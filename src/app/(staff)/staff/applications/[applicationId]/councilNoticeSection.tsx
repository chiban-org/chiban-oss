import {
  ProofForm,
  SignContinuityForms,
} from '@/app/(staff)/staff/boards/hearings/[hearingId]/NoticeSection'
import { NoticeChecklist } from '@/components/notices/NoticeChecklist'
import type { CouncilHearingNotices } from '@/features/mapAmendments/councilNotices'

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
          {canRecord && n.scheduled ? <ProofForm view={n.work} today={today} /> : null}
          {canRecord ? <SignContinuityForms view={n.work} today={today} /> : null}
        </section>
      ))}
    </>
  )
}
