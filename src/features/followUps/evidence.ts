import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { documents } from '@/db/schema'
import { isPrintedLetter, noticeProofDocumentIds } from '@/features/documents/evidence'
import { isEvidenceKind } from '@/features/documents/types'

export type FollowUpEvidenceRefusal = 'document_not_found' | 'wrong_document'

export async function followUpEvidenceRefusal(
  db: DbOrTx,
  applicationId: string,
  documentId: string,
): Promise<FollowUpEvidenceRefusal | null> {
  const [document] = await db
    .select({
      recordKind: documents.recordKind,
      recordId: documents.recordId,
      docKind: documents.docKind,
    })
    .from(documents)
    .where(eq(documents.id, documentId))
  if (document?.recordKind !== 'application' || document.recordId !== applicationId) {
    return 'document_not_found'
  }
  if (!isEvidenceKind(document.docKind)) return 'wrong_document'
  if (await isPrintedLetter(db, documentId)) return 'wrong_document'
  if ((await noticeProofDocumentIds(db, [documentId])).size > 0) return 'wrong_document'
  return null
}
