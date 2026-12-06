import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { recordIssuedDecisionTx } from '@/features/applications/staffDecision'
import type { TransitionError } from '@/features/applications/transition'
import type { Actor } from '@/features/auth/actor'
import { attachDocument } from '@/features/documents/attach'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { transitionErrorOf } from '@/features/lifecycle/kinds/applicationErrors'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { buildPermitPdf } from '@/features/permits/permitDocuments'
import { getObjectStore, type ObjectStore } from '@/features/storage/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface IssueInput {
  applicationId: string
  expectedRowVersion?: number
  effectiveOn?: CivilDate
  decidedBy?: DeciderRef
}

export interface IssueDeps {
  store?: ObjectStore
  now?: Date
}

export async function issueInTransaction(
  tx: Tx,
  actor: Actor,
  input: IssueInput,
  signal: AbortSignal,
  deps: IssueDeps = {},
): Promise<Result<{ documentId: string }, TransitionError>> {
  const [row] = await tx
    .select({ rowVersion: applications.rowVersion, number: applications.number })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
  const moved = await moveApplication(
    tx,
    actor,
    {
      applicationId: input.applicationId,
      purpose: 'issue',
      coreTarget: 'issued',
      expectedRowVersion: input.expectedRowVersion ?? row?.rowVersion ?? 0,
      ...(input.effectiveOn === undefined ? {} : { effectiveOn: input.effectiveOn }),
      ...(input.decidedBy === undefined ? {} : { decidedBy: input.decidedBy }),
    },
    signal,
    deps.now,
  )
  if (!moved.ok) return err(transitionErrorOf(moved.error))
  await recordIssuedDecisionTx(tx, actor, input.applicationId, signal)
  const pdf = await buildPermitPdf(tx, input.applicationId, signal)
  if (!pdf.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'An issued permit could not be rendered', {
      applicationId: input.applicationId,
    })
  }
  const store = deps.store ?? getObjectStore()
  const stored = await storeGeneratedBytes(tx, store, pdf.value, 'application/pdf', signal)
  const attached = await attachDocument(
    tx,
    actor,
    {
      target: { kind: 'application', id: input.applicationId },
      title: `Permit ${row?.number ?? ''}`.trim(),
      docKind: 'issued_permit',
      file: {
        sha256: stored.sha256,
        filename: `${row?.number ?? 'permit'}-permit.pdf`,
        contentType: 'application/pdf',
      },
      audiences: ['project_parties'],
      isPublic: false,
    },
    signal,
  )
  const closed = await closeIfIssuanceCloses(tx, actor, input, signal, deps.now)
  if (!closed.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'An issued permit could not be closed', {
      applicationId: input.applicationId,
    })
  }
  return ok({ documentId: attached.documentId })
}

async function closeIfIssuanceCloses(
  tx: Tx,
  actor: Actor,
  { applicationId, effectiveOn }: IssueInput,
  signal: AbortSignal,
  now: Date | undefined,
): Promise<Result<void, TransitionError>> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null || app.typeBody.workflow.closesOn !== 'issuance') return ok(undefined)
  const closed = await moveApplication(
    tx,
    actor,
    {
      applicationId,
      purpose: 'close',
      coreTarget: 'closed',
      closureReason: 'issuance',
      expectedRowVersion: app.rowVersion,
      ...(effectiveOn === undefined ? {} : { effectiveOn }),
    },
    signal,
    now,
  )
  return closed.ok ? ok(undefined) : err(transitionErrorOf(closed.error))
}

export async function issueApplication(
  db: Db,
  actor: Actor,
  input: IssueInput,
  signal: AbortSignal,
  deps: IssueDeps = {},
): Promise<Result<{ documentId: string }, TransitionError>> {
  signal.throwIfAborted()
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    return await issueInTransaction(tx, actor, input, signal, deps)
  })
}
