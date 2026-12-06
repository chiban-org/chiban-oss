import { eq } from 'drizzle-orm'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/layout/PageHeader'
import { RecordLayout } from '@/components/layout/RecordLayout'
import { SeePublicLink } from '@/components/SeePublicLink'
import { StatusChip } from '@/components/StatusChip'
import { BalanceDueNotice } from '@/components/staff/BalanceDueNotice'
import { NoPermission } from '@/components/staff/NoPermission'
import { cutoverRows } from '@/db/schema'
import { hasFullRecordAccess } from '@/features/access/roles'
import { loadAmendForm } from '@/features/applications/amendForm'
import { loadLateAppealWarning } from '@/features/applications/appealTimeliness'
import { closureStage, finalChecklistLabel } from '@/features/applications/closureStage'
import { loadApplicationContext } from '@/features/applications/context'
import { getLimitedApplicationView } from '@/features/applications/limitedApplicationView'
import { loadPlanInput } from '@/features/applications/plan/planInput'
import {
  getStaffApplicationView,
  type StaffApplicationView,
} from '@/features/applications/staffApplicationView'
import { applicationStatusText } from '@/features/applications/statusText'
import { hasBoardClassification, planWork } from '@/features/applications/workPlan'
import { hostedActions } from '@/features/applications/workPlanTypes'
import { loadMunicipalitiesPanel } from '@/features/boards/municipalitiesPanel'
import { loadBoardPanel } from '@/features/boards/panelData'
import { counterIntakeLine } from '@/features/counter/intake/intakeProvenance'
import { withLettersToMail } from '@/features/decisions/letterPlan'
import { loadStandaloneDeterminations } from '@/features/determinations/standaloneForms'
import { loadApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import { inspectableTypes } from '@/features/inspections/eligibility'
import { returnedCheckNotices } from '@/features/ledger/balanceNotice'
import { loadLicenseCheckPanel } from '@/features/licenseChecks/licenseCheckPanel'
import { loadApplicationPayments } from '@/features/payments/applicationPayments'
import { loadCorrectionForm } from '@/features/permits/correction/correctionForm'
import { applicationPublicHref } from '@/features/publicSite/publicHref'
import { requireStaffContext, type StaffContext } from '@/server/requireStaff'
import { ApplicationFacts, ApplicationRail, StatusStrip } from './applicationRail'
import { loadCaseSections } from './caseSections'
import { CaseSectionsView } from './caseSectionsView'
import { DoThisNow } from './doThisNow'
import { loadDueInspection } from './dueInspection'
import { loadFollowUpsData } from './followUpsData'
import { loadInspectionsPanelData } from './inspectionsPanel'
import { loadInspectorWork, seesInspectorView } from './inspectorData'
import { InspectorRecord } from './inspectorRecord'
import { loadLettersData } from './lettersData'
import { LettersToMail } from './lettersToMail'
import { LimitedRecord } from './limitedRecord'
import { MunicipalitiesPanel } from './municipalitiesPanel'
import { loadNotesData } from './notesData'
import { applicationPanels } from './panelSet'
import { abilitiesOf } from './planAbilities'
import { mayAddToRecord } from './recordStage'
import { headerStatus, RecordSummary } from './recordSummary'
import { loadRecordsData } from './recordsData'
import { RequirementsList } from './requirementsList'
import { loadResponsibleData } from './responsibleData'
import { ResponsibleStaff } from './responsibleStaff'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Props {
  params: Promise<{ applicationId: string }>
}

async function limitedPage(ctx: StaffContext, applicationId: string) {
  const view = await getLimitedApplicationView(ctx.db, ctx.actor, applicationId, ctx.signal)
  if (view === null) return <NoPermission title="Application" action="open this application" />
  return <LimitedRecord view={view} />
}

async function loadAll(ctx: StaffContext, applicationId: string) {
  const loading = getStaffApplicationView(ctx.db, ctx.actor, applicationId, new Date(), ctx.signal)
  const [
    view,
    records,
    balanceNotices,
    payments,
    inspections,
    board,
    hearings,
    imported,
    correction,
    responsible,
    notes,
    intake,
    license,
    letters,
    amend,
    lateAppeal,
    checklists,
    determinations,
    caseSections,
    municipalities,
    followUpPanels,
  ] = await Promise.all([
    loading,
    loading.then((v) => (v === null ? null : loadRecordsData(ctx, applicationId, v.projectId))),
    returnedCheckNotices(ctx.db, [applicationId], ctx.signal),
    loadApplicationPayments(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadInspectionsPanelData(ctx, applicationId),
    loadBoardPanel(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadApplicationHearingsPanel(ctx.db, ctx.actor, applicationId, ctx.signal),
    ctx.db
      .select({ legacyNumber: cutoverRows.legacyNumber })
      .from(cutoverRows)
      .where(eq(cutoverRows.applicationId, applicationId)),
    loadCorrectionForm(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadResponsibleData(ctx, applicationId),
    loadNotesData(ctx, applicationId),
    counterIntakeLine(ctx.db, applicationId),
    loadLicenseCheckPanel(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadLettersData(ctx, applicationId),
    loadAmendForm(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadApplicationContext(ctx.db, applicationId, ctx.signal).then((app) =>
      loadLateAppealWarning(ctx.db, app, ctx.signal),
    ),
    inspectableTypes(ctx.db, applicationId, ctx.signal),
    loadStandaloneDeterminations(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadCaseSections(ctx, applicationId),
    loadMunicipalitiesPanel(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadFollowUpsData(ctx, applicationId),
  ])
  if (view === null || records === null) return null
  return {
    view,
    records,
    balanceNotices,
    payments,
    inspections,
    board,
    hearings,
    legacyNumber: imported[0]?.legacyNumber ?? null,
    intake,
    correction,
    amend,
    responsible,
    notes,
    license,
    letters,
    lateAppeal,
    finalLabel: finalChecklistLabel(checklists),
    determinations,
    caseSections,
    municipalities,
    ...followUpPanels,
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { applicationId } = await params
  if (!UUID.test(applicationId)) return { title: 'Application' }
  const ctx = await requireStaffContext()
  const number = hasFullRecordAccess(ctx.actor)
    ? (await getStaffApplicationView(ctx.db, ctx.actor, applicationId, new Date(), ctx.signal))
        ?.number
    : (await getLimitedApplicationView(ctx.db, ctx.actor, applicationId, ctx.signal))?.number
  return { title: number === undefined ? 'Application' : `Application ${number}` }
}

export default async function StaffApplicationPage({ params }: Props) {
  const { applicationId } = await params
  if (!UUID.test(applicationId)) notFound()
  const ctx = await requireStaffContext()
  if (!hasFullRecordAccess(ctx.actor)) return await limitedPage(ctx, applicationId)
  const loaded = await loadAll(ctx, applicationId)
  if (loaded === null) notFound()
  if (await seesInspectorView(ctx, loaded)) {
    const work = await loadInspectorWork(ctx, loaded.inspections)
    return <InspectorRecord input={loaded} work={work} viewerId={ctx.actor.userId} />
  }
  const due = await loadDueInspection(ctx, loaded.inspections)
  const ready = { ...loaded, due }
  const { view, balanceNotices, correction, amend } = ready
  const origin = { legacyNumber: ready.legacyNumber, intake: ready.intake }
  const pinned = await loadPlanInput(ctx.db, {
    ref: { kind: 'application', id: applicationId },
    viewer: ctx.actor,
    signal: ctx.signal,
    now: new Date(),
    offered:
      ready.caseSections === null
        ? null
        : new Set(ready.caseSections.panel.moves.map((m) => m.transitionKey)),
  })
  const planned = planWork(view, ready.board, {
    pinned,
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
  const status = (
    <StatusChip
      status={headerStatus(view)}
      label={applicationStatusText(
        view.status,
        view.substep,
        view.substeps,
        hasBoardClassification(view.classification),
      )}
    />
  )
  const notice = <BalanceDueNotice notices={balanceNotices} />
  const responsibleData = {
    ...loaded.responsible,
    canManage: loaded.responsible.canManage && mayAddToRecord(view.state),
  }
  const responsible = <ResponsibleStaff applicationId={view.id} data={responsibleData} />
  return (
    <main>
      <PageHeader
        kicker={view.typeLabel}
        title={view.number}
        status={status}
        lead={view.projectTitle}
        summary={<RecordSummary view={view} plan={plan} board={loaded.board !== null} />}
        actions={<SeePublicLink href={applicationPublicHref(view)} />}
      />
      {view.resubmissionWarning === null ? null : <p role="note">{view.resubmissionWarning}</p>}
      <RecordLayout
        rail={
          <ApplicationRail
            view={view}
            plan={plan}
            notice={notice}
            correction={correction}
            amend={amend}
          />
        }
        railFooter={<ApplicationFacts view={view} origin={origin} responsible={responsible} />}
        strip={
          <StatusStrip
            view={view}
            plan={plan}
            notice={notice}
            origin={origin}
            correction={correction}
            amend={amend}
            responsible={responsible}
          />
        }
        empty={parts.empty}
        history={parts.history}
      >
        <DoThisNow plan={plan} input={ready} />
        <RequirementsList plan={plan} input={ready} />
        <LettersToMail data={ready.letters} />
        <CaseSectionsView sections={ready.caseSections} />
        <MunicipalitiesPanel data={ready.municipalities} />
        {parts.filled}
      </RecordLayout>
    </main>
  )
}
