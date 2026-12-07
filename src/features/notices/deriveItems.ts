import type { Tx } from '@/db/client'
import { noticeItems, noticeSets } from '@/db/schema'
import { type DeriveError, type DeriveInput, planNoticeRows } from '@/features/notices/noticePlan'
import { ok, type Result } from '@/types/result'

export type { DeriveError, DeriveInput } from '@/features/notices/noticePlan'
export { mailsToNoOne } from '@/features/notices/noticePlan'

export async function deriveNoticeItems(
  tx: Tx,
  input: DeriveInput,
  signal: AbortSignal,
): Promise<Result<{ setId: string; items: number }, DeriveError>> {
  const planned = await planNoticeRows(tx, input, signal)
  if (!planned.ok) return planned
  const [set] = await tx
    .insert(noticeSets)
    .values({
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      applicationId: input.applicationId,
      ownerCaseKind: 'application',
      ownerCaseId: input.applicationId,
      anchorDate: input.anchorDate,
      noApplicableRequirements: planned.value.noApplicableRequirements,
    })
    .returning({ id: noticeSets.id })
  const setId = set?.id ?? ''
  const stamped = planned.value.rows.map((r) => ({ ...r, setId }))
  if (stamped.length > 0) await tx.insert(noticeItems).values(stamped)
  return ok({ setId, items: stamped.length })
}
