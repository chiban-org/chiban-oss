import { and, eq, ne } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { clocks, noticeSets } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { currentIssuedList } from '@/features/abutters/queries'
import { hasOpenRegeneration } from '@/features/abutters/staleList'
import { loadApplicationContext } from '@/features/applications/context'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { requireDue } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { markClockMet } from '@/features/clocks/startClocks'
import { type DeriveError, deriveNoticeItems } from '@/features/notices/deriveItems'
import { type NoticeStatus, noticeStatus } from '@/features/notices/noticeStatus'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export const RECEIPT_SUBJECT = 'receipt'
export const SUPERSEDED_RECEIPT_SUBJECT = 'receipt_superseded'

export function receiptSetOutOfDate(
  set: { abutterListId: string | null } | undefined,
  issuedListId: string | null,
): boolean {
  return set !== undefined && issuedListId !== null && set.abutterListId !== issuedListId
}

export type ReceiptNoticeError =
  | 'forbidden'
  | 'not_found'
  | 'no_receipt_requirements'
  | 'already_prepared'
  | DeriveError

export async function prepareReceiptNotices(
  db: Db,
  actor: Actor,
  input: { applicationId: string },
  signal: AbortSignal,
): Promise<Result<{ noticeSetId: string }, ReceiptNoticeError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<{ noticeSetId: string }, ReceiptNoticeError>(db, async (tx) => {
    await lockClosuresShared(tx)
    if ((await lockApplication(tx, input.applicationId)) === null) return err('not_found')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null || app.receivedDate === null) return err('not_found')
    const classification = loadPack().classifications.find(
      (c) => c.key === app.typeBody.classification,
    )
    if (classification === undefined || !hasReceiptNotices(classification)) {
      return err('no_receipt_requirements')
    }
    const [existing] = await tx
      .select({ id: noticeSets.id, abutterListId: noticeSets.abutterListId })
      .from(noticeSets)
      .where(and(eq(noticeSets.subjectKind, RECEIPT_SUBJECT), eq(noticeSets.subjectId, app.id)))
    const issued = await currentIssuedList(tx, app.id, signal)
    if (existing !== undefined && !receiptSetOutOfDate(existing, issued?.id ?? null)) {
      return err('already_prepared')
    }
    if (await hasOpenRegeneration(tx, app.id)) return err('list_out_of_date')
    if (existing !== undefined) {
      await tx
        .update(noticeSets)
        .set({ subjectKind: SUPERSEDED_RECEIPT_SUBJECT })
        .where(eq(noticeSets.id, existing.id))
    }
    const derived = await deriveNoticeItems(
      tx,
      {
        subjectKind: RECEIPT_SUBJECT,
        subjectId: app.id,
        applicationId: app.id,
        anchorDate: app.receivedDate,
        stage: 'on_receipt',
      },
      signal,
    )
    if (!derived.ok) return err(derived.error)
    await tx
      .update(noticeSets)
      .set({ abutterListId: issued?.id ?? null })
      .where(eq(noticeSets.id, derived.value.setId))
    if (existing !== undefined) await syncReceiptClocks(tx, derived.value.setId, signal)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'notice.receipt.prepare',
        entityType: 'application',
        entityId: app.id,
        after: {
          noticeSetId: derived.value.setId,
          items: derived.value.items,
          ...(existing === undefined ? {} : { supersededNoticeSetId: existing.id }),
        },
      },
      signal,
    )
    return ok({ noticeSetId: derived.value.setId })
  })
}

export function leadKeyOf(requirementKey: string, requirementVersion: number): string | null {
  const rule = loadPack().rules.find(
    (r) => r.key === requirementKey && r.version === requirementVersion,
  )
  return rule?.kind === 'notice_requirement' ? rule.leadRuleKey : null
}

async function lockReceiptSet(tx: Tx, setId: string) {
  const [set] = await tx.select().from(noticeSets).where(eq(noticeSets.id, setId)).for('update')
  return set
}

function latestProofDate(items: NoticeStatus['items']): CivilDate | undefined {
  return items
    .flatMap((i) => (i.proof === null ? [] : [i.proof.effectiveOn]))
    .sort((x, y) => compareCivil(x, y))
    .at(-1)
}

export async function syncReceiptClocks(tx: Tx, setId: string, signal: AbortSignal) {
  const set = await lockReceiptSet(tx, setId)
  const status = await noticeStatus(tx, setId, signal)
  if (set?.subjectKind !== RECEIPT_SUBJECT || set.applicationId === null) return status
  const leadKeys = new Set(
    status.items.flatMap((i) => {
      const key =
        i.source === 'pack_rule' ? leadKeyOf(i.requirementKey, i.requirementVersion) : null
      return key === null ? [] : [key]
    }),
  )
  for (const leadKey of leadKeys) {
    const items = status.items.filter(
      (i) =>
        i.source === 'pack_rule' && leadKeyOf(i.requirementKey, i.requirementVersion) === leadKey,
    )
    const [clock] = await tx
      .select()
      .from(clocks)
      .where(
        and(
          clocksOfApplication(set.applicationId),
          eq(clocks.ruleKey, leadKey),
          ne(clocks.status, 'superseded'),
        ),
      )
    if (clock === undefined) continue
    const noticed = items.every((i) => i.state === 'proved_on_time')
    const last = latestProofDate(items) ?? requireDue(clock)
    if (noticed && clock.status !== 'met') {
      await markClockMet(tx, set.applicationId, leadKey, last, signal)
    }
    if (noticed && clock.status === 'met' && clock.metOn !== last) {
      await tx.update(clocks).set({ metOn: last }).where(eq(clocks.id, clock.id))
    }
    if (!noticed && clock.status === 'met') {
      await tx.update(clocks).set({ status: 'running', metOn: null }).where(eq(clocks.id, clock.id))
    }
  }
  return status
}
