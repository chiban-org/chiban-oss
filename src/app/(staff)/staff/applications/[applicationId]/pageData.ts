import { eq } from 'drizzle-orm'
import { cutoverRows } from '@/db/schema'
import { loadAmendForm } from '@/features/applications/amendForm'
import { loadLateAppealWarning } from '@/features/applications/appealTimeliness'
import { finalChecklistLabel } from '@/features/applications/closureStage'
import { loadApplicationContext } from '@/features/applications/context'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { loadMunicipalitiesPanel } from '@/features/boards/municipalitiesPanel'
import { loadBoardPanel } from '@/features/boards/panelData'
import { counterIntakeLine } from '@/features/counter/intake/intakeProvenance'
import { loadStandaloneDeterminations } from '@/features/determinations/standaloneForms'
import { withheldByDeclaredRule } from '@/features/disclosure/withheld'
import { loadApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import { inspectableTypes } from '@/features/inspections/eligibility'
import { returnedCheckNotices } from '@/features/ledger/balanceNotice'
import { loadLicenseCheckPanel } from '@/features/licenseChecks/licenseCheckPanel'
import { loadApplicationPayments } from '@/features/payments/applicationPayments'
import { loadCorrectionForm } from '@/features/permits/correction/correctionForm'
import type { StaffContext } from '@/server/requireStaff'
import { loadCaseSections } from './caseSections'
import { loadFollowUpsData } from './followUpsData'
import { loadInspectionsPanelData } from './inspectionsPanel'
import { loadLettersData } from './lettersData'
import { loadNotesData } from './notesData'
import { loadRecordsData } from './recordsData'
import { loadResponsibleData } from './responsibleData'

export async function loadAll(ctx: StaffContext, applicationId: string) {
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
    publicWithheld,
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
    withheldByDeclaredRule(ctx.db, { kind: 'application', id: applicationId }),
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
    publicWithheld,
    ...followUpPanels,
  }
}

export type LoadedPage = NonNullable<Awaited<ReturnType<typeof loadAll>>>
