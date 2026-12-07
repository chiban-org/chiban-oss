import type { Tx } from '@/db/client'
import { noticeItems, noticeSetMembers, noticeSets } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { ItemRow } from '@/features/notices/deriveItemRows'
import { type DeriveError, type DeriveInput, planNoticeRows } from '@/features/notices/noticePlan'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { ok, type Result } from '@/types/result'

export interface CaseNoticeInput extends Omit<DeriveInput, 'applicationId'> {
  owner: CaseRef
  applicationIds: readonly string[]
}

function sameNotice(row: ItemRow): string {
  return [
    row.requirementKey,
    row.requirementVersion,
    row.source,
    row.channel,
    row.recipientKey ?? '',
    row.recipientName ?? '',
  ].join('|')
}

function earliestPerNotice(rows: readonly ItemRow[]): ItemRow[] {
  const kept = new Map<string, ItemRow>()
  for (const row of rows) {
    const key = sameNotice(row)
    const held = kept.get(key)
    if (held === undefined || compareCivil(row.dueOn as CivilDate, held.dueOn as CivilDate) < 0) {
      kept.set(key, row)
    }
  }
  return [...kept.values()]
}

export async function deriveCaseNoticeItems(
  tx: Tx,
  input: CaseNoticeInput,
  signal: AbortSignal,
): Promise<Result<{ setId: string; items: number }, DeriveError>> {
  const rows: ItemRow[] = []
  let noneApply = true
  for (const applicationId of input.applicationIds) {
    const planned = await planNoticeRows(tx, { ...input, applicationId }, signal)
    if (!planned.ok) return planned
    rows.push(...planned.value.rows)
    noneApply = noneApply && planned.value.noApplicableRequirements
  }
  const items = earliestPerNotice(rows)
  const [set] = await tx
    .insert(noticeSets)
    .values({
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      applicationId: input.owner.kind === 'application' ? input.owner.id : null,
      ownerCaseKind: input.owner.kind,
      ownerCaseId: input.owner.id,
      anchorDate: input.anchorDate,
      noApplicableRequirements: items.length === 0 && noneApply,
    })
    .returning({ id: noticeSets.id })
  const setId = set?.id ?? ''
  const members = [...new Set(input.applicationIds)].map((applicationId) => ({
    noticeSetId: setId,
    applicationId,
  }))
  if (members.length > 0) await tx.insert(noticeSetMembers).values(members)
  const stamped = items.map((r) => ({ ...r, setId }))
  if (stamped.length > 0) await tx.insert(noticeItems).values(stamped)
  return ok({ setId, items: stamped.length })
}
