import { and, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { documents, hearings, noticeSets } from '@/db/schema'
import { evidenceOf } from '@/features/documents/evidence'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StepRefs } from '@/features/lifecycle/steps/types'

async function countOf(rows: Promise<{ id: string }[]>): Promise<number> {
  return (await rows).length
}

export async function refsBelongTo(db: DbOrTx, ref: CaseRef, refs: StepRefs): Promise<boolean> {
  if (refs.documentIds.length + refs.hearingIds.length + refs.noticeSetIds.length === 0) {
    return true
  }
  if (ref.kind !== 'application') return false
  const unique = (ids: string[]) => [...new Set(ids)]
  const documentIds = unique(refs.documentIds)
  const hearingIds = unique(refs.hearingIds)
  const noticeSetIds = unique(refs.noticeSetIds)
  const found = {
    documents:
      documentIds.length === 0
        ? 0
        : await countOf(
            db
              .select({ id: documents.id })
              .from(documents)
              .where(and(inArray(documents.id, documentIds), evidenceOf(ref.id))),
          ),
    hearings:
      hearingIds.length === 0
        ? 0
        : await countOf(
            db
              .select({ id: hearings.id })
              .from(hearings)
              .where(and(inArray(hearings.id, hearingIds), eq(hearings.applicationId, ref.id))),
          ),
    noticeSets:
      noticeSetIds.length === 0
        ? 0
        : await countOf(
            db
              .select({ id: noticeSets.id })
              .from(noticeSets)
              .where(
                and(inArray(noticeSets.id, noticeSetIds), eq(noticeSets.applicationId, ref.id)),
              ),
          ),
  }
  return (
    found.documents === documentIds.length &&
    found.hearings === hearingIds.length &&
    found.noticeSets === noticeSetIds.length
  )
}
