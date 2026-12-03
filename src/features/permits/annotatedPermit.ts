import { and, eq, isNull, ne } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { documents } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { attachDocument } from '@/features/documents/attach'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { loadPermitData } from '@/features/permits/permitData'
import { renderPermit } from '@/features/permits/permitDocuments'
import type { ObjectStore } from '@/features/storage/objectStore'

export const CONDITIONS_SATISFIED_MARK = 'conditions permanently satisfied'

export async function storeConditionsSatisfiedPermit(
  tx: Tx,
  actor: Actor,
  target: { applicationId: string; store: ObjectStore },
  signal: AbortSignal,
): Promise<string> {
  const { applicationId, store } = target
  const data = await loadPermitData(tx, applicationId, signal)
  if (data === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'An annotated permit could not be rendered', {
      applicationId,
    })
  }
  const { number } = data.application
  const stored = await storeGeneratedBytes(
    tx,
    store,
    await renderPermit(tx, data, signal),
    'application/pdf',
    signal,
  )
  const attached = await attachDocument(
    tx,
    actor,
    {
      target: { kind: 'application', id: applicationId },
      title: `Permit ${number} (${CONDITIONS_SATISFIED_MARK})`,
      docKind: 'issued_permit',
      file: {
        sha256: stored.sha256,
        filename: `${number}-permit-conditions-satisfied.pdf`,
        contentType: 'application/pdf',
      },
      audiences: ['project_parties'],
      isPublic: false,
    },
    signal,
  )
  await tx
    .update(documents)
    .set({ supersededBy: attached.documentId })
    .where(
      and(
        eq(documents.recordKind, 'application'),
        eq(documents.recordId, applicationId),
        eq(documents.docKind, 'issued_permit'),
        isNull(documents.supersededBy),
        ne(documents.id, attached.documentId),
      ),
    )
  return attached.documentId
}
