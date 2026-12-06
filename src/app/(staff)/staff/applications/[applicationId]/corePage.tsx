import { closureStage } from '@/features/applications/closureStage'
import { planWork } from '@/features/applications/workPlan'
import { hostedActions } from '@/features/applications/workPlanTypes'
import { withLettersToMail } from '@/features/decisions/letterPlan'
import type { StaffContext } from '@/server/requireStaff'
import { loadDueInspection } from './dueInspection'
import type { LoadedPage } from './pageData'
import { applicationPanels } from './panelSet'
import { abilitiesOf } from './planAbilities'
import { RecordFrame } from './recordFrame'

export async function CorePage({ ctx, loaded }: { ctx: StaffContext; loaded: LoadedPage }) {
  const due = await loadDueInspection(ctx, loaded.inspections)
  const ready = { ...loaded, due }
  const { view } = ready
  const planned = planWork(view, ready.board, {
    reviewers: ready.records.reviewers.length,
    abilities: abilitiesOf(ready),
    responsible: ready.responsible.current?.name ?? null,
    inspection: due?.step ?? null,
    closure: {
      ...closureStage(ready.inspections.history, new Set(ready.inspections.reinspectableIds)),
      dueFinal: due?.row.isFinal === true,
      finalLabel: ready.finalLabel,
    },
    lateAppeal: ready.lateAppeal,
  })
  const plan = withLettersToMail(planned, ready.letters.letters)
  const parts = applicationPanels({ ...ready, hosted: hostedActions(plan) })
  return <RecordFrame ready={ready} plan={plan} parts={parts} caseView={null} />
}
