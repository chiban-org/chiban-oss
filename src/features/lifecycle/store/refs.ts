import { and, eq, inArray, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { documents, hearings, legislativeHearings, noticeSets } from '@/db/schema'
import { evidenceOf } from '@/features/documents/evidence'
import { servedNoticeSets, servesApplication } from '@/features/hearings/caseOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StepRefs } from '@/features/lifecycle/steps/types'
import { caseDocumentRecord } from '@/features/lifecycle/store/caseRow'

async function countOf(rows: Promise<{ id: string }[]>): Promise<number> {
  return (await rows).length
}

async function otherKindRefs(db: DbOrTx, ref: CaseRef, refs: StepRefs): Promise<boolean> {
  const others =
    refs.hearingIds.length + refs.noticeSetIds.length + refs.legislativeHearingIds.length
  const record = await caseDocumentRecord(db, ref)
  if (others > 0 || record === null) return false
  const documentIds = [...new Set(refs.documentIds)]
  const found = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        inArray(documents.id, documentIds),
        eq(documents.recordKind, record.kind),
        eq(documents.recordId, record.id),
      ),
    )
  return found.length === documentIds.length
}

export async function refsBelongTo(db: DbOrTx, ref: CaseRef, refs: StepRefs): Promise<boolean> {
  const total =
    refs.documentIds.length +
    refs.hearingIds.length +
    refs.noticeSetIds.length +
    refs.legislativeHearingIds.length
  if (total === 0) {
    return true
  }
  if (ref.kind !== 'application') return await otherKindRefs(db, ref, refs)
  const unique = (ids: string[]) => [...new Set(ids)]
  const documentIds = unique(refs.documentIds)
  const hearingIds = unique(refs.hearingIds)
  const noticeSetIds = unique(refs.noticeSetIds)
  const legislativeIds = unique(refs.legislativeHearingIds)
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
              .where(and(inArray(hearings.id, hearingIds), servesApplication(ref.id))),
          ),
    legislative:
      legislativeIds.length === 0
        ? 0
        : await countOf(
            db
              .select({ id: legislativeHearings.id })
              .from(legislativeHearings)
              .where(
                and(
                  inArray(legislativeHearings.id, legislativeIds),
                  eq(legislativeHearings.applicationId, ref.id),
                ),
              ),
          ),
    noticeSets:
      noticeSetIds.length === 0
        ? 0
        : await countOf(
            db
              .select({ id: noticeSets.id })
              .from(noticeSets)
              .where(
                and(
                  inArray(noticeSets.id, noticeSetIds),
                  or(
                    eq(noticeSets.applicationId, ref.id),
                    inArray(noticeSets.id, await servedNoticeSets(db, ref.id)),
                  ),
                ),
              ),
          ),
  }
  return (
    found.documents === documentIds.length &&
    found.hearings === hearingIds.length &&
    found.noticeSets === noticeSetIds.length &&
    found.legislative === legislativeIds.length
  )
}
