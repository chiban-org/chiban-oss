import { asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applicationConditions, parcels, projects } from '@/db/schema'
import { canViewApplication, isProjectParty } from '@/features/access/queries'
import { type ApplicationStage, stageOf } from '@/features/applications/applicationStage'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash } from '@/features/applications/submitApplication'
import type { Actor } from '@/features/auth/actor'
import { getVersion } from '@/features/config/store'
import { listDocuments } from '@/features/documents/listDocuments'
import type { DocumentListRow } from '@/features/documents/types'
import type { FormBody } from '@/features/forms/formSchema'
import type { FieldValue } from '@/features/forms/validateSubmission'
import { getLayerStatus } from '@/features/gis/layerStatus'
import { type HonestValue, honestFromLayer } from '@/features/honest/honest'
import { type FeeBalance, feeBalance } from '@/features/ledger/feeBalance'
import { type ApplicationStatus, applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { displayIdsFor } from '@/features/parcels/displayId'
import { computeConvenienceFee } from '@/features/payments/convenienceFee'
import { getPaymentSettings } from '@/features/payments/paymentSettings'
import { getActiveProcessor } from '@/features/payments/processorAccounts'
import { applicantMayWithdraw, ENDING_ROLES } from '@/features/portal/endApplication'
import {
  feeEstimateFor,
  moneyHistoryFor,
  type PortalFeeEstimate,
  type PortalMoneyEntry,
} from '@/features/portal/portalMoney'
import {
  decisionDue,
  type PortalRecordFacts,
  recordFacts,
} from '@/features/portal/portalRecordFacts'
import { portalStateLabel } from '@/features/portal/portalStateLabel'
import { hasFullRecordAccess, isActiveParty } from '@/features/projects/access'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { isUuid } from '@/utils/uuid'

const PAYER_ROLES = ['applicant', 'owner', 'agent', 'contractor'] as const
const DOCUMENT_LIMIT = 50

export interface PortalApplicationView {
  applicationId: string
  projectId: string
  number: string
  typeLabel: string
  state: string
  stage: ApplicationStage
  status: ApplicationStatus
  stateLabel: string
  parcel: { id: string; displayId: string | null; siteAddress: HonestValue<string> }
  form: FormBody | null
  values: Record<string, FieldValue>
  attestationText: string
  attestationSha256: string
  decisionDue: { date: CivilDate; late: boolean } | null
  record: PortalRecordFacts
  conditions: { text: string; status: 'unmet' | 'met' | 'waived' }[]
  documents: DocumentListRow[]
  fees: FeeBalance
  feeEstimate: PortalFeeEstimate
  onlineTotalCents: number
  convenienceCents: number
  canPay: boolean
  payAtOffice: boolean
  history: PortalMoneyEntry[]
  canEdit: boolean
  canUpload: boolean
  isParty: boolean
}

export async function getPortalApplicationView(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<PortalApplicationView, 'not_found'>> {
  signal.throwIfAborted()
  if (!isUuid(applicationId)) return err('not_found')
  if (!(await canViewApplication(db, actor, applicationId, signal))) return err('not_found')
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) return err('not_found')
  const [project] = await db
    .select({ parcelId: projects.parcelId, title: projects.title })
    .from(projects)
    .where(eq(projects.id, app.projectId))
  const [parcel] = await db
    .select({ siteAddress: parcels.siteAddress })
    .from(parcels)
    .where(eq(parcels.id, project?.parcelId ?? ''))
  const layer = await getLayerStatus(db, 'parcels', now, signal)
  const display = await displayIdsFor(db, project === undefined ? [] : [project.parcelId])
  const formVersion = await getVersion(db, app.pins.form, signal)
  const fullForm = formVersion?.body as FormBody | undefined
  const form = fullForm === undefined ? null : hideStaffOnly(fullForm)
  const staffKeys = new Set(
    (fullForm?.fields ?? []).filter((f) => f.staffOnly === true).map((f) => f.key),
  )
  const stage = stageOf(app)
  const fees = await feeBalance(db, applicationId, signal)
  const isParty = hasFullRecordAccess(actor)
    ? false
    : await isActiveParty(db, actor.userId, app.projectId)
  const payer = await isProjectParty(db, actor, app.projectId, [...PAYER_ROLES], signal)
  const mayEnd = await isProjectParty(
    db,
    actor,
    app.projectId,
    [...ENDING_ROLES[stage.draft ? 'delete_draft' : 'withdraw']],
    signal,
  )
  const settings = await getPaymentSettings(db, signal)
  const online = (await getActiveProcessor(db, signal)).state === 'known'
  const payable = fees.dueCents > 0 && payer
  const convenienceCents = computeConvenienceFee(
    fees.dueCents,
    settings.convenienceFee,
    'card_online',
  )
  const writable = stage.category === 'intake'
  const conditions = await db
    .select()
    .from(applicationConditions)
    .where(eq(applicationConditions.applicationId, applicationId))
    .orderBy(asc(applicationConditions.changedAt))
  return ok({
    applicationId,
    projectId: app.projectId,
    number: app.number,
    typeLabel: app.typeBody.label,
    state: app.state,
    stage,
    status: applicationStatusOf(app, app.hold),
    stateLabel: portalStateLabel(app),
    parcel: {
      id: project?.parcelId ?? '',
      displayId: project === undefined ? null : (display.get(project.parcelId) ?? null),
      siteAddress: honestFromLayer(layer, parcel?.siteAddress ?? null),
    },
    form,
    values: Object.fromEntries(Object.entries(app.values).filter(([k]) => !staffKeys.has(k))),
    attestationText: app.typeBody.attestationText,
    attestationSha256: attestationHash(app.typeBody.attestationText),
    decisionDue: await decisionDue(db, applicationId, stage, signal),
    record: recordFacts(app, project?.title ?? app.number, {
      mayEnd,
      withdrawable: await applicantMayWithdraw(db, app, signal),
    }),
    conditions: conditions.map((c) => ({ text: c.textSnapshot, status: c.status })),
    documents: (
      await listDocuments(
        db,
        actor,
        { record: { kind: 'application', id: applicationId }, limit: DOCUMENT_LIMIT },
        signal,
      )
    ).rows,
    fees,
    feeEstimate: await feeEstimateFor(db, app, stage, signal),
    onlineTotalCents: fees.dueCents + convenienceCents,
    convenienceCents,
    canPay: payable && online,
    payAtOffice: payable && !online,
    history: await moneyHistoryFor(db, actor, applicationId),
    canEdit: stage.draft && isParty,
    canUpload: writable && isParty,
    isParty,
  })
}

function hideStaffOnly(form: FormBody): FormBody {
  return { ...form, fields: form.fields.filter((f) => f.staffOnly !== true) }
}
