import { CasePanel } from '@/components/lifecycle/CasePanel'
import type { CitationRow, CitationWithDue, FinalOrderRow } from '@/db/schema'
import { citationFineLines } from '@/features/citations/citationPdf'
import type {
  CaseCitationView,
  CasePlanCitation,
  CasePlanHearing,
} from '@/features/citations/citationPlan'
import {
  CITATION_SERVICE_METHOD_LABELS,
  FINAL_NOTICE_METHOD_LABELS,
  FINAL_ORDER_KIND_LABELS,
} from '@/features/citations/labels'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { actionKey, type CaseAction } from '@/features/enforcement/workPlanTypes'
import { formatCivilDate } from '@/lib/formatDate'
import { formatCents } from '@/lib/money'
import { recordCaseMoveAction } from '../../cases/caseMoveActions'
import {
  CitationAppealForm,
  CitationResponseForm,
  FinalOrderNoticeForm,
  IssueCitationForm,
  RemedyResultForm,
  WithdrawCitationForm,
} from './CitationForms'
import {
  CitationHearingNoticeForm,
  RecordCitationHearingForm,
  ScheduleCitationHearingForm,
} from './CitationHearingForms'
import type { Can } from './can'
import {
  awaitingResponse,
  type CitationCaseAction,
  citationActionsFor,
  hasOpenStep,
} from './citationPanelActions'
import { Section } from './Section'

const variant = 'outline'

function serviceLine(c: CitationRow): string {
  const method = CITATION_SERVICE_METHOD_LABELS[c.serviceMethod]
  if (c.serviceMethod === 'adult_on_premises') {
    return `Served: ${method}. The person cited was not on the premises.`
  }
  if (c.serviceMethod === 'posting')
    return `Served: ${method}. Earlier attempts: ${c.postingAttempts ?? ''}`
  return `Served: ${method}.`
}

function CitationFacts({ c, label }: { c: CitationWithDue; label: string }) {
  return (
    <>
      <p className="font-medium">{`Citation ${c.number}. ${label}.`}</p>
      <p>{`${c.ordinanceSection}, ${c.fineLabel}.`}</p>
      {citationFineLines(c).map((line) => (
        <p key={line}>{line}</p>
      ))}
      <p>{`Response due ${formatCivilDate(c.responseDue.due)}.`}</p>
      <p>{serviceLine(c)}</p>
      <p>{`Copy delivered for the town to ${c.deliveredToOfficialName} on ${formatCivilDate(c.deliveredToOfficialOn)}.`}</p>
    </>
  )
}

function hearingLine(h: CasePlanHearing, board: string): string {
  const when = `Hearing at the ${board} meeting on ${formatCivilDate(h.meetingDate)}.`
  if (h.meetingStatus === 'cancelled') return `${when} The meeting was cancelled.`
  const notice =
    h.noticeSentOn === null
      ? `Notice due by ${formatCivilDate(h.noticeDue.due)}.`
      : `Notice sent ${formatCivilDate(h.noticeSentOn)}.`
  return `${when} ${notice}`
}

export function appealLine(o: FinalOrderRow): string {
  if (o.appealWaived || o.appealDue === null) return 'Appeal waived'
  const filed = o.appealFiledOn === null ? '' : `. Appeal filed ${formatCivilDate(o.appealFiledOn)}`
  return `Court appeal window ends ${formatCivilDate(o.appealDue.due)}${filed}`
}

function FinalOrderFacts({ o, can }: { o: FinalOrderRow; can: Can }) {
  return (
    <>
      <p className="font-medium">{`Final order entered ${formatCivilDate(o.enteredOn)}. ${FINAL_ORDER_KIND_LABELS[o.kind]}.`}</p>
      {o.fineCents === null ? null : <p>{`Fine ordered: ${formatCents(o.fineCents)}.`}</p>}
      {o.remedyText === null || o.remedyDueOn === null ? null : (
        <p>{`Remedy: ${o.remedyText} Due ${formatCivilDate(o.remedyDueOn)}.`}</p>
      )}
      <p>{appealLine(o)}</p>
      {o.noticeSentOn === null || o.noticeMethod === null ? null : (
        <p>{`Notice sent ${formatCivilDate(o.noticeSentOn)} by ${FINAL_NOTICE_METHOD_LABELS[o.noticeMethod].toLowerCase()}.`}</p>
      )}
      {can.manage && !o.appealWaived && o.appealFiledOn === null ? (
        <details>
          <summary className="cursor-pointer font-medium">Record a court appeal</summary>
          <CitationAppealForm finalOrderId={o.id} />
        </details>
      ) : null}
    </>
  )
}

function FormFor({
  action,
  detail,
  plan,
}: {
  action: CitationCaseAction
  detail: CaseDetail
  plan: CasePlanCitation
}) {
  switch (action.kind) {
    case 'issue_citation':
      return <IssueCitationForm detail={detail} plan={plan} variant={variant} />
    case 'record_citation_response':
      return <CitationResponseForm citationId={action.citationId} variant={variant} />
    case 'schedule_citation_hearing':
      return (
        <ScheduleCitationHearingForm citationId={action.citationId} plan={plan} variant={variant} />
      )
    case 'record_citation_hearing_notice':
      return <CitationHearingNoticeForm hearingId={action.hearingId} variant={variant} />
    case 'record_citation_hearing':
      return <RecordCitationHearingForm hearingId={action.hearingId} variant={variant} />
    case 'record_final_order_notice':
      return <FinalOrderNoticeForm finalOrderId={action.finalOrderId} variant={variant} />
    case 'record_remedy_result':
      return <RemedyResultForm finalOrderId={action.finalOrderId} variant={variant} />
  }
}

function CitationBlock({
  view,
  detail,
  plan,
  can,
  hosted,
}: {
  view: CaseCitationView
  detail: CaseDetail
  plan: CasePlanCitation
  can: Can
  hosted: ReadonlySet<string>
}) {
  const forms = can.manage ? citationActionsFor(view).filter((a) => !hosted.has(actionKey(a))) : []
  return (
    <article className="record-item space-y-2">
      <CitationFacts c={view.citation} label={view.label} />
      {view.hearing === null ? null : <p>{hearingLine(view.hearing, plan.boardName ?? 'board')}</p>}
      {view.finalOrder === null ? null : <FinalOrderFacts o={view.finalOrder} can={can} />}
      {forms.map((action) => (
        <details key={actionKey(action)}>
          <summary className="cursor-pointer font-medium">{FORM_TITLES[action.kind]}</summary>
          <FormFor action={action} detail={detail} plan={plan} />
        </details>
      ))}
      {can.manage && awaitingResponse(view) ? (
        <details>
          <summary className="cursor-pointer font-medium">Withdraw the citation</summary>
          <WithdrawCitationForm citationId={view.citation.id} />
        </details>
      ) : null}
    </article>
  )
}

export function CitationSection({
  detail,
  can,
  hosted,
}: {
  detail: CaseDetail
  can: Can
  hosted: ReadonlySet<string>
}) {
  const plan = detail.citation
  if (plan === null) return null
  const issuable =
    can.manage &&
    plan.offered &&
    !plan.citations.some(awaitingResponse) &&
    !hosted.has('issue_citation')
  return (
    <Section id="citations" title="Citations">
      {plan.citations.length === 0 ? <p>No citation has been issued on this case.</p> : null}
      {plan.citations.map((view) => (
        <div key={view.citation.id}>
          {hasOpenStep(view, detail.today) ? (
            <CitationBlock view={view} detail={detail} plan={plan} can={can} hosted={hosted} />
          ) : (
            <p>{`Citation ${view.citation.number}: ${view.label}.`}</p>
          )}
          {view.panel === null ? null : (
            <CasePanel panel={view.panel} action={recordCaseMoveAction} ownPage />
          )}
        </div>
      ))}
      {issuable ? (
        <details>
          <summary className="cursor-pointer font-medium">{FORM_TITLES.issue_citation}</summary>
          <IssueCitationForm detail={detail} plan={plan} variant={variant} />
        </details>
      ) : null}
    </Section>
  )
}

const FORM_TITLES: Readonly<Record<CitationCaseAction['kind'], string>> = {
  issue_citation: 'Issue a citation',
  record_citation_response: 'Record a payment or hearing request',
  schedule_citation_hearing: 'Schedule or move the hearing',
  record_citation_hearing_notice: 'Record the hearing notice',
  record_citation_hearing: 'Record the hearing',
  record_final_order_notice: 'Record the notice of the final order',
  record_remedy_result: 'Record whether the violation was remedied',
}

export { FormFor as CitationActionForm }
