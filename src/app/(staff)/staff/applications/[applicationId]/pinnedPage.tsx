import { AppError, ErrorIds } from '@/constants/errorIds'
import { closureStage } from '@/features/applications/closureStage'
import { planWork } from '@/features/applications/plan/pinnedPlan'
import { loadPlanInput } from '@/features/applications/plan/planInput'
import { hostedActions } from '@/features/applications/plan/planTypes'
import { withLettersToMail } from '@/features/decisions/letterPlan'
import type { StaffContext } from '@/server/requireStaff'
import { CaseSectionsView } from './caseSectionsView'
import { loadDueInspection } from './dueInspection'
import { moveHosts } from './movePointer'
import type { LoadedPage } from './pageData'
import { applicationPanels } from './panelSet'
import { loadPinnedFacts } from './pinnedFacts'
import { abilitiesOf } from './planAbilities'
import { RecordFrame } from './recordFrame'

export async function PinnedPage({ ctx, loaded }: { ctx: StaffContext; loaded: LoadedPage }) {
  const due = await loadDueInspection(ctx, loaded.inspections)
  const ready = { ...loaded, due }
  const { view, caseSections } = ready
  const pinned = await loadPlanInput(ctx.db, {
    ref: { kind: 'application', id: view.id },
    viewer: ctx.actor,
    signal: ctx.signal,
    now: new Date(),
    offered:
      caseSections === null ? null : new Set(caseSections.panel.moves.map((m) => m.transitionKey)),
  })
  if (pinned === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `Application ${view.id} has no lifecycle`)
  }
  const planned = planWork(
    view,
    ready.board,
    {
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
    },
    pinned,
  )
  const plan = withLettersToMail(planned, ready.letters.letters)
  const facts = await loadPinnedFacts(ctx.db, { kind: 'application', id: view.id }, pinned)
  const parts = applicationPanels({ ...ready, hosted: hostedActions(plan), pinned: facts })
  return (
    <RecordFrame
      ready={ready}
      plan={plan}
      parts={parts}
      caseView={<CaseSectionsView sections={caseSections} input={ready} hostOf={moveHosts(plan)} />}
    />
  )
}
