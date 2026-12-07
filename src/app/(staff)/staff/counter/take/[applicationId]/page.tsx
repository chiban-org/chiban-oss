import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { saveIntakeAction } from '@/app/(staff)/staff/counter/intakeActions'
import { IntakeForm } from '@/components/counter/intake/IntakeForm'
import { IntakeStepNav } from '@/components/counter/intake/IntakeStepNav'
import { IntakeSummary } from '@/components/counter/intake/IntakeSummary'
import { PageHeader } from '@/components/layout/PageHeader'
import { NoPermission } from '@/components/staff/NoPermission'
import { env } from '@/config/env'
import { loadDocumentChecklist } from '@/features/applications/documentChecklistView'
import { mayActAsPlumbingOwnerOf } from '@/features/applications/plumbingOwner'
import { hasCapability } from '@/features/authz/capabilities'
import { mayUseCounter } from '@/features/counter/counterAccess'
import {
  currentTakeStep,
  type TakeStep,
  takeStepLinks,
} from '@/features/counter/intake/intakeSteps'
import { type CounterIntakeView, loadCounterIntake } from '@/features/counter/intake/intakeView'
import { listDocuments } from '@/features/documents/listDocuments'
import {
  type ApplicationPayments,
  loadApplicationPayments,
} from '@/features/payments/applicationPayments'
import { townTimeZone } from '@/features/town/timeZone'
import { requireStaffContext, type StaffContext } from '@/server/requireStaff'
import { isUuid } from '@/utils/uuid'
import { DocumentsStep } from './documentsStep'
import { DoneStep, FeeStep } from './finishSteps'
import { SubmitStep } from './submitStep'

export const metadata: Metadata = { title: 'Take an application' }

export const dynamic = 'force-dynamic'

const DOCUMENT_LIMIT = 100

interface Props {
  params: Promise<{ applicationId: string }>
  searchParams: Promise<{ step?: string; from?: string }>
}

const FROM_QUICK_ISSUE =
  'This permit needs documents before it can be issued, so it was taken for review with the answers entered. Add or accept each document, submit it, then issue it from the record.'

const LEADS: Record<TakeStep, string> = {
  form: 'Fill in the application with the applicant. Staff-only questions are shown too.',
  documents: 'Scan or upload what the applicant brought.',
  submit: 'Confirm the applicant signed the paper attestation, then submit.',
  fee: 'Take the fee that is due now.',
  done: 'The application is in the review queue.',
  withdrawn: 'This unfinished application was discarded.',
}

async function documentsBody(ctx: StaffContext, view: CounterIntakeView): Promise<ReactNode> {
  const record = { kind: 'application' as const, id: view.applicationId }
  const can = (capability: Parameters<typeof hasCapability>[2]) =>
    hasCapability(ctx.db, ctx.actor.userId, capability, ctx.signal)
  const [docs, checklist, managesDocuments, managesApplication, plumbingOwner] = await Promise.all([
    listDocuments(ctx.db, ctx.actor, { record, limit: DOCUMENT_LIMIT }, ctx.signal),
    loadDocumentChecklist(ctx.db, ctx.actor, view.applicationId, ctx.signal),
    can('document.manage'),
    can('application.manage'),
    mayActAsPlumbingOwnerOf(ctx.db, ctx.actor, view.applicationId, ctx.signal),
  ])
  const canFile = managesDocuments || plumbingOwner
  const canAccept = managesApplication || plumbingOwner
  return (
    <DocumentsStep
      applicationId={view.applicationId}
      documents={docs.rows}
      checklist={checklist}
      permissions={{ canFile, canAccept, canUploadOther: canFile }}
      maxBytes={env.MAX_UPLOAD_BYTES}
    />
  )
}

async function stepBody(
  ctx: StaffContext,
  view: CounterIntakeView,
  current: { step: TakeStep; payments: ApplicationPayments | null },
): Promise<ReactNode> {
  const { step, payments } = current
  if (step === 'form') {
    return (
      <IntakeForm
        applicationId={view.applicationId}
        form={view.form}
        initialValues={view.values}
        save={saveIntakeAction}
      />
    )
  }
  if (step === 'documents') return await documentsBody(ctx, view)
  if (step === 'submit') {
    const checklist = await loadDocumentChecklist(ctx.db, ctx.actor, view.applicationId, ctx.signal)
    return <SubmitStep view={view} missingDocuments={checklist?.missingToFile ?? []} />
  }
  if (step === 'fee') {
    return payments === null ? (
      <DoneStep view={view} />
    ) : (
      <FeeStep view={view} payments={payments} />
    )
  }
  if (step === 'done') return <DoneStep view={view} />
  return <p role="status">{`${view.number} was discarded and withdrawn.`}</p>
}

export default async function TakeApplicationPage({ params, searchParams }: Props) {
  const [{ applicationId }, { step: requested, from }] = await Promise.all([params, searchParams])
  if (!isUuid(applicationId)) notFound()
  const ctx = await requireStaffContext()
  if (!(await mayUseCounter(ctx.db, ctx.actor, ctx.signal))) {
    return <NoPermission title="Counter" action="take applications at the counter" />
  }
  const [view, zone] = await Promise.all([
    loadCounterIntake(ctx.db, applicationId, ctx.signal),
    townTimeZone(ctx.db, ctx.signal),
  ])
  if (view === null) notFound()
  const payments =
    view.state === 'draft'
      ? null
      : await loadApplicationPayments(ctx.db, ctx.actor, applicationId, ctx.signal)
  const step = currentTakeStep({
    state: view.state,
    stateCategory: view.stateCategory,
    enteredBy: view.enteredBy,
    filed: view.filed,
    payTiming: view.payTiming,
    dueCents: payments?.balance.dueCents ?? 0,
    requested,
  })
  return (
    <main>
      <PageHeader
        kicker="Counter"
        title={view.typeLabel}
        lead={LEADS[step]}
        summary={<IntakeSummary view={view} zone={zone} />}
      />
      {step === 'withdrawn' ? null : (
        <IntakeStepNav
          applicationId={applicationId}
          steps={takeStepLinks(view.payTiming)}
          current={step}
          draft={view.state === 'draft'}
        />
      )}
      {from === 'quick_issue' && step === 'documents' ? (
        <p role="status">{FROM_QUICK_ISSUE}</p>
      ) : null}
      {await stepBody(ctx, view, { step, payments })}
    </main>
  )
}
