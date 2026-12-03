import { ActionForm } from '@/components/ActionForm'
import { AreaField, CheckField, SelectField, TextField } from '@/components/staff/fields'
import type { CasePlanCitation } from '@/features/citations/citationPlan'
import { packCitationRule } from '@/features/citations/citationRule'
import {
  CITATION_SERVICE_METHOD_LABELS,
  FINAL_NOTICE_METHOD_LABELS,
} from '@/features/citations/labels'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import {
  citationAppealAction,
  citationResponseAction,
  finalOrderNoticeAction,
  issueCitationAction,
  remedyResultAction,
  withdrawCitationAction,
} from '../citationActions'
import { Hidden } from './Section'

type Variant = 'default' | 'outline'

export function ResidentInformedField() {
  return (
    <CheckField
      name="residentInformed"
      label="When left at the home: it was left with a resident 18 or older who was told what it says."
    />
  )
}

export const NOTICE_METHODS: [string, string][] = Object.entries<string>(FINAL_NOTICE_METHOD_LABELS)

const POSTING_HINT =
  'Use only after personal delivery, leaving it with an adult on the premises, and mail were not possible.'

function serviceOptions(): [string, string][] {
  const methods = packCitationRule()?.serviceMethods ?? []
  return methods.map((m) => [m, CITATION_SERVICE_METHOD_LABELS[m]])
}

export function IssueCitationForm({
  detail,
  plan,
  variant,
}: {
  detail: CaseDetail
  plan: CasePlanCitation
  variant: Variant
}) {
  const findings = detail.findings.filter((f) => plan.entries.some((e) => e.findingId === f.id))
  return (
    <ActionForm action={issueCitationAction} submitLabel="Issue citation" variant={variant}>
      <Hidden name="caseId" value={detail.staff.row.id} />
      <SelectField
        label="Finding"
        name="findingId"
        options={findings.map((f) => [f.id, `${f.provisionRef}: ${f.facts}`] as const)}
        required
      />
      <SelectField
        label="Fine schedule entry"
        name="fineEntryId"
        options={plan.entries.map((e) => [e.entryId, e.label] as const)}
        hint="Only entries offered for an open finding on this case are listed."
        required
      />
      <TextField label="Date issued" name="issuedOn" type="date" required />
      <TextField label="Time issued" name="issuedAt" type="time" required />
      <TextField label="Name of the person cited" name="violatorName" required />
      <TextField label="Address of the person cited" name="violatorAddress" required />
      <TextField label="Date of the offense" name="offenseOn" type="date" required />
      <TextField label="Time of the offense" name="offenseAt" type="time" required />
      <AreaField label="Facts of the offense" name="facts" required />
      <SelectField
        label="How the citation was served"
        name="serviceMethod"
        options={serviceOptions()}
        hint={POSTING_HINT}
        required
      />
      <CheckField
        name="violatorAbsent"
        label="When left with an adult on the premises: the person cited was not on the premises."
      />
      <AreaField
        label="Earlier attempts to serve, when posted"
        name="postingAttempts"
        hint={POSTING_HINT}
      />
      <TextField label="Copy delivered for the town to" name="deliveredToName" required />
      <TextField label="Date the copy was delivered" name="deliveredOn" type="date" required />
    </ActionForm>
  )
}

export function CitationResponseForm({
  citationId,
  variant,
}: {
  citationId: string
  variant: Variant
}) {
  return (
    <ActionForm action={citationResponseAction} submitLabel="Record response" variant={variant}>
      <Hidden name="citationId" value={citationId} />
      <SelectField
        label="Response"
        name="kind"
        options={[
          ['paid', 'The fine was paid'],
          ['hearing_requested', 'A hearing was requested in writing'],
        ]}
        required
      />
      <TextField label="Date received" name="receivedOn" type="date" required />
    </ActionForm>
  )
}

export function WithdrawCitationForm({ citationId }: { citationId: string }) {
  return (
    <ActionForm
      action={withdrawCitationAction}
      submitLabel="Withdraw citation"
      confirm={{
        title: 'Withdraw this citation?',
        body: 'The citation stops counting toward any fine. This cannot be undone.',
        confirmLabel: 'Withdraw citation',
      }}
      compact
    >
      <Hidden name="citationId" value={citationId} />
      <AreaField label="Reason" name="reason" required />
    </ActionForm>
  )
}

export function FinalOrderNoticeForm({
  finalOrderId,
  variant,
}: {
  finalOrderId: string
  variant: Variant
}) {
  return (
    <ActionForm action={finalOrderNoticeAction} submitLabel="Record notice" variant={variant}>
      <Hidden name="finalOrderId" value={finalOrderId} />
      <TextField label="Date sent" name="sentOn" type="date" required />
      <SelectField label="How it was sent" name="method" options={NOTICE_METHODS} required />
      <ResidentInformedField />
    </ActionForm>
  )
}

export function RemedyResultForm({
  finalOrderId,
  variant,
}: {
  finalOrderId: string
  variant: Variant
}) {
  return (
    <ActionForm action={remedyResultAction} submitLabel="Record remedy result" variant={variant}>
      <Hidden name="finalOrderId" value={finalOrderId} />
      <SelectField
        label="Was the violation remedied?"
        name="remedied"
        options={[
          ['yes', 'Yes'],
          ['no', 'No'],
        ]}
        required
      />
      <TextField label="Date checked" name="on" type="date" required />
    </ActionForm>
  )
}

export function CitationAppealForm({ finalOrderId }: { finalOrderId: string }) {
  return (
    <ActionForm action={citationAppealAction} submitLabel="Record appeal" variant="outline">
      <Hidden name="finalOrderId" value={finalOrderId} />
      <TextField label="Date the appeal was filed in court" name="filedOn" type="date" required />
    </ActionForm>
  )
}
