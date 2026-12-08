import { ActionForm } from '@/components/ActionForm'
import { AppealGraph, type GraphNode } from '@/components/appeals/AppealGraph'
import { SelectField, TextField } from '@/components/staff/fields'
import { appealCaseLine } from '@/features/appeals/appealCaseLine'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { APPEAL_OUTCOME_OPTIONS, labelFor } from '@/features/building/labels'
import { formatCivilDate } from '@/lib/formatDate'
import { lowerFirst } from '@/lib/words'
import { recordAppealAction, resolveAppealAction } from './buildingActions'

type AppealRow = StaffApplicationView['appeals'][number]

function filedText(a: AppealRow): string {
  return `Filed ${formatCivilDate(a.filedOn)} by ${a.appellantName}.`
}

function resolvedText(resolvedOn: string, outcome: string): string {
  return `Resolved ${formatCivilDate(resolvedOn)}: ${lowerFirst(labelFor(APPEAL_OUTCOME_OPTIONS, outcome))}.`
}

function appealLine(a: AppealRow): string {
  const filed = filedText(a)
  if (a.resolvedOn === null) return `${filed} Open.`
  return `${filed} ${resolvedText(a.resolvedOn, a.outcome ?? '')}`
}

function caseStatusText(a: AppealRow, stateLabel: string): string {
  const permitOutcome = APPEAL_OUTCOME_OPTIONS.some(([key]) => key === a.outcome)
  if (a.resolvedOn === null || a.outcome === null || !permitOutcome) return `${stateLabel}.`
  return resolvedText(a.resolvedOn, a.outcome)
}

function RouteFields({ routes }: { routes: StaffApplicationView['appealRoutes'] }) {
  const choice = routes.map((r) => [r.key, r.label] as const)
  return (
    <>
      {routes.length > 1 ? <SelectField label="Appeal" name="routeKey" options={choice} /> : null}
      {routes.some((r) => r.asksNoticeReceipt) ? (
        <TextField label="Date notice received" name="noticeReceivedOn" type="date" />
      ) : null}
    </>
  )
}

function RecordAppealForm({ view }: { view: StaffApplicationView }) {
  if (!view.acceptsAppeal || !view.permissions.canRecordAppeal) return null
  return (
    <details>
      <summary>Record an appeal</summary>
      <ActionForm action={recordAppealAction} submitLabel="Record appeal">
        <input type="hidden" name="applicationId" value={view.id} />
        <TextField label="Appellant" name="appellantName" required />
        <TextField label="Filed on" name="filedOn" type="date" defaultValue={view.today} required />
        <RouteFields routes={view.appealRoutes} />
      </ActionForm>
    </details>
  )
}

function AppealItem({ appeal }: { appeal: AppealRow }) {
  const line = appealCaseLine(appeal)
  if (line === null) return <li className="record-item pb-3">{appealLine(appeal)}</li>
  return (
    <li className="record-item pb-3">
      <span>{`${filedText(appeal)} ${caseStatusText(appeal, line.stateLabel)}`}</span>{' '}
      <a href={`/staff/appeals/${appeal.id}`}>Open the appeal</a>
    </li>
  )
}

function awaitsResolution(a: AppealRow): boolean {
  const line = appealCaseLine(a)
  return line === null ? a.resolvedOn === null : line.resolvable
}

function ResolveAppealForm({ view }: { view: StaffApplicationView }) {
  const open = view.appeals.some(awaitsResolution)
  if (!open || !view.permissions.canRecordAppeal) return null
  return (
    <details>
      <summary>Resolve the appeal</summary>
      <ActionForm action={resolveAppealAction} submitLabel="Resolve appeal">
        <input type="hidden" name="applicationId" value={view.id} />
        <SelectField label="Outcome" name="outcome" options={APPEAL_OUTCOME_OPTIONS} />
        <TextField
          label="Resolved on"
          name="resolvedOn"
          type="date"
          defaultValue={view.today}
          required
        />
      </ActionForm>
    </details>
  )
}

export function hasAppeals(view: StaffApplicationView, graph: readonly GraphNode[]): boolean {
  return view.appeals.length > 0 || graph.length > 0
}

export function AppealsPanel({ view, graph }: { view: StaffApplicationView; graph: GraphNode[] }) {
  return (
    <section aria-label="Appeals" id="appeals">
      <h2>Appeals</h2>
      {hasAppeals(view, graph) ? null : <p>No appeal has been filed.</p>}
      {view.appeals.length === 0 ? null : (
        <ul className="list-none p-0">
          {view.appeals.map((a) => (
            <AppealItem key={a.id} appeal={a} />
          ))}
        </ul>
      )}
      {graph.length === 0 ? null : <AppealGraph nodes={graph} />}
      <ResolveAppealForm view={view} />
      <RecordAppealForm view={view} />
    </section>
  )
}
