import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { noticeItems, noticeProofSupersessions, noticeProofs, noticeSets } from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { leadKeyOf, RECEIPT_SUBJECT, syncReceiptClocks } from '@/features/notices/receiptNotices'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'

interface MovableItem {
  id: string
  setId: string
  requirementKey: string
  requirementVersion: number
}

function publicRequirement(item: MovableItem): boolean {
  const rule = loadPack().rules.find(
    (r) => r.key === item.requirementKey && r.version === item.requirementVersion,
  )
  return rule?.kind === 'notice_requirement' && 'public' in rule.recipients
}

async function townPostingsBeside(
  tx: Tx,
  moved: readonly MovableItem[],
  from: CivilDate,
): Promise<MovableItem[]> {
  const setIds = [...new Set(moved.filter(publicRequirement).map((item) => item.setId))]
  if (setIds.length === 0) return []
  return await tx
    .select({
      id: noticeItems.id,
      setId: noticeItems.setId,
      requirementKey: noticeItems.requirementKey,
      requirementVersion: noticeItems.requirementVersion,
    })
    .from(noticeItems)
    .where(
      and(
        inArray(noticeItems.setId, setIds),
        eq(noticeItems.source, 'town_setting'),
        eq(noticeItems.dueOn, from),
      ),
    )
    .for('update')
}

export interface ReceiptItemMove {
  applicationId: string
  leadRuleKey: string
  from: CivilDate
  to: CivilDate
  closedOn?: CivilDate
  keepProved?: boolean
  determinationAnswer?: { determinationKey: string; answer: string }
}

function moveAudit(input: ReceiptItemMove): { action: string; detail: Record<string, unknown> } {
  return input.determinationAnswer === undefined
    ? { action: 'subject_due.office_closure', detail: { closedOn: input.closedOn ?? null } }
    : { action: 'subject_due.determination_answer', detail: input.determinationAnswer }
}

async function withoutLiveProof(tx: Tx, items: MovableItem[]): Promise<MovableItem[]> {
  if (items.length === 0) return items
  const proved = await tx
    .select({ itemId: noticeProofs.itemId })
    .from(noticeProofs)
    .where(
      and(
        inArray(
          noticeProofs.itemId,
          items.map((item) => item.id),
        ),
        notInArray(
          noticeProofs.id,
          sql`(select ${noticeProofSupersessions.proofId} from ${noticeProofSupersessions})`,
        ),
      ),
    )
  const provedIds = new Set(proved.map((p) => p.itemId))
  return items.filter((item) => !provedIds.has(item.id))
}

export async function moveReceiptNoticeItems(
  tx: Tx,
  actor: AnyActor,
  input: ReceiptItemMove,
  signal: AbortSignal,
): Promise<number> {
  if (compareCivil(input.to, input.from) <= 0) return 0
  return await rewriteReceiptNoticeItems(tx, actor, input, signal)
}

export async function rewriteReceiptNoticeItems(
  tx: Tx,
  actor: AnyActor,
  input: ReceiptItemMove,
  signal: AbortSignal,
): Promise<number> {
  signal.throwIfAborted()
  if (input.to === input.from) return 0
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
  const led = candidates.filter(
    (item) => leadKeyOf(item.requirementKey, item.requirementVersion) === input.leadRuleKey,
  )
  const all = [...led, ...(await townPostingsBeside(tx, led, input.from))]
  const items = input.keepProved === true ? await withoutLiveProof(tx, all) : all
  const audit = moveAudit(input)
  for (const item of items) {
    await tx.update(noticeItems).set({ dueOn: input.to }).where(eq(noticeItems.id, item.id))
    await writeAudit(
      tx,
      {
        actor: toAuditActor(actor),
        action: audit.action,
        entityType: 'notice_items',
        entityId: item.id,
        before: { due: input.from },
        after: { ruleKey: item.requirementKey, due: input.to, ...audit.detail },
      },
      signal,
    )
  }
  for (const setId of new Set(items.map((item) => item.setId))) {
    await syncReceiptClocks(tx, setId, signal)
  }
  return items.length
}
