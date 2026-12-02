import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { noticeItems, noticeSets } from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { leadKeyOf, RECEIPT_SUBJECT, syncReceiptClocks } from '@/features/notices/receiptNotices'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export async function moveReceiptNoticeItems(
  tx: Tx,
  actor: AnyActor,
  input: {
    applicationId: string
    leadRuleKey: string
    from: CivilDate
    to: CivilDate
    closedOn?: CivilDate
  },
  signal: AbortSignal,
): Promise<number> {
  signal.throwIfAborted()
  if (compareCivil(input.to, input.from) <= 0) return 0
  const requirementKeys = loadPack().rules.flatMap((rule) =>
    rule.kind === 'notice_requirement' && rule.leadRuleKey === input.leadRuleKey ? [rule.key] : [],
  )
  if (requirementKeys.length === 0) return 0
  const candidates = await tx
    .select({
      id: noticeItems.id,
      setId: noticeItems.setId,
      requirementKey: noticeItems.requirementKey,
      requirementVersion: noticeItems.requirementVersion,
    })
    .from(noticeItems)
    .innerJoin(noticeSets, eq(noticeSets.id, noticeItems.setId))
    .where(
      and(
        eq(noticeSets.subjectKind, RECEIPT_SUBJECT),
        eq(noticeSets.applicationId, input.applicationId),
        eq(noticeItems.source, 'pack_rule'),
        inArray(noticeItems.requirementKey, requirementKeys),
        eq(noticeItems.dueOn, input.from),
      ),
    )
    .for('update', { of: noticeItems })
  const items = candidates.filter(
    (item) => leadKeyOf(item.requirementKey, item.requirementVersion) === input.leadRuleKey,
  )
  for (const item of items) {
    await tx.update(noticeItems).set({ dueOn: input.to }).where(eq(noticeItems.id, item.id))
    await writeAudit(
      tx,
      {
        actor: toAuditActor(actor),
        action: 'subject_due.office_closure',
        entityType: 'notice_items',
        entityId: item.id,
        before: { due: input.from },
        after: {
          ruleKey: item.requirementKey,
          due: input.to,
          closedOn: input.closedOn ?? null,
        },
      },
      signal,
    )
  }
  for (const setId of new Set(items.map((item) => item.setId))) {
    await syncReceiptClocks(tx, setId, signal)
  }
  return items.length
}
