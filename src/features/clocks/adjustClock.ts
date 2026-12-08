import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, Tx } from '@/db/client'
import { clockAdjustments, clocks, documents } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import {
  adjustmentAllowed,
  type ClockAdjustmentKind,
  MAX_ADJUSTMENT_DAYS,
} from '@/features/clocks/adjustmentKinds'
import { caseDocumentRecord } from '@/features/lifecycle/store/caseRow'
import { poolProblem } from '@/features/lifecycle/vocabulary/clockExtensions/usage'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { addDays, type CivilDate, daysBetween } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ClockRow = typeof clocks.$inferSelect

export interface AdjustInput {
  clockId: string
  kind: 'extension' | 'waiver' | 'statutory_exception'
  days?: number
  newDue?: CivilDate
  reason: string
  applicantConsent?: boolean
  evidenceDocumentId?: string
  legalAuthority?: { citation: string; explanation: string }
}

export type AdjustError =
  | 'forbidden'
  | 'not_found'
  | 'clock_not_open'
  | 'not_extendable'
  | 'not_waivable'
  | 'adjustment_not_allowed'
  | 'authority_required'
  | 'consent_required'
  | 'consent_evidence_required'
  | 'reason_required'
  | 'due_required'
  | 'days_out_of_range'
  | 'no_due_date'
  | 'extension_pool_exhausted'

export interface RecordedAdjustment {
  kind: ClockAdjustmentKind
  days: number | null
  newDue: CivilDate | null
  reason: string
  legalAuthority?: { citation: string; explanation: string }
  applicantConsent?: boolean
  evidenceDocumentId?: string
  stopsClock?: boolean
  extension?: ExtensionDetail
}

export interface ExtensionDetail {
  kind: string
  switchesOffConsequence: boolean
  consentDocumentIds?: readonly string[]
  groupId?: string
  revives?: boolean
}

const REOPENED_BY_NEW_DUE: readonly ClockRow['status'][] = ['overdue']

function nextStatus(clock: ClockRow, adj: RecordedAdjustment): ClockRow['status'] {
  if (adj.stopsClock === true) return 'stopped'
  if (adj.newDue === null) return clock.status
  const reopened =
    REOPENED_BY_NEW_DUE.includes(clock.status) ||
    (clock.status === 'lapsed' && adj.extension?.revives === true)
  return reopened ? 'running' : clock.status
}

function extensionColumns(extension: ExtensionDetail | undefined) {
  return {
    extensionKind: extension?.kind ?? null,
    switchesOffConsequence: extension?.switchesOffConsequence ?? false,
    consentDocumentIds: extension?.consentDocumentIds ?? null,
    groupId: extension?.groupId ?? null,
  }
}

export async function recordAdjustment(
  tx: Tx,
  actor: AnyActor,
  clock: ClockRow,
  adj: RecordedAdjustment,
  signal: AbortSignal,
): Promise<void> {
  if (clock.currentDue === null && adj.newDue !== null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A clock with no due date cannot take a new due', {
      clockId: clock.id,
    })
  }
  const rule = loadPack().rules.find(
    (r) => r.key === clock.ruleKey && r.version === clock.ruleVersion,
  )
  if (rule?.kind === 'clock' && !adjustmentAllowed(rule, adj.kind)) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack rule does not allow this adjustment', {
      ruleKey: clock.ruleKey,
      kind: adj.kind,
    })
  }
  await tx.insert(clockAdjustments).values({
    clockId: clock.id,
    kind: adj.kind,
    days: adj.days,
    newDue: adj.newDue,
    reason: adj.reason,
    legalAuthority: adj.legalAuthority ?? null,
    applicantConsent: adj.applicantConsent ?? false,
    evidenceDocumentId: adj.evidenceDocumentId ?? null,
    ...extensionColumns(adj.extension),
    createdBy: actorLabel(actor),
  })
  await tx
    .update(clocks)
    .set({
      currentDue: adj.newDue ?? clock.currentDue,
      status: nextStatus(clock, adj),
    })
    .where(eq(clocks.id, clock.id))
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: `clock.${adj.kind}`,
      entityType: clock.caseKind,
      entityId: clock.caseId,
      before: { currentDue: clock.currentDue },
      after: { clockId: clock.id, ruleKey: clock.ruleKey, newDue: adj.newDue, reason: adj.reason },
    },
    signal,
  )
}

async function evidenceBelongs(
  tx: Tx,
  documentId: string | undefined,
  clock: ClockRow,
): Promise<boolean> {
  if (documentId === undefined) return true
  const owner = { kind: clock.caseKind, id: clock.caseId }
  const record =
    owner.kind === 'application'
      ? { kind: 'application', id: owner.id }
      : await caseDocumentRecord(tx, owner)
  if (record === null) return false
  const [doc] = await tx
    .select({ recordKind: documents.recordKind, recordId: documents.recordId })
    .from(documents)
    .where(eq(documents.id, documentId))
  return doc?.recordKind === record.kind && doc.recordId === record.id
}

function daysInRange(days: number): boolean {
  return Number.isInteger(days) && days >= 1 && days <= MAX_ADJUSTMENT_DAYS
}

export function checkAdjustment(
  rule: ClockRule,
  input: Pick<AdjustInput, 'kind' | 'applicantConsent' | 'evidenceDocumentId'>,
): AdjustError | null {
  if (!adjustmentAllowed(rule, input.kind)) return 'adjustment_not_allowed'
  if (input.kind === 'extension') {
    if (!rule.extension.allowed) return 'not_extendable'
    if (rule.extension.by === 'applicant_consent' && input.applicantConsent !== true) {
      return 'consent_required'
    }
  }
  if (input.kind === 'waiver' && !rule.waivable) return 'not_waivable'
  if (input.kind === 'waiver' && rule.waiverConsent === 'applicant_written') {
    if (input.applicantConsent !== true) return 'consent_required'
    if (input.evidenceDocumentId === undefined) return 'consent_evidence_required'
  }
  return null
}

function capabilityFor(kind: AdjustInput['kind'], rule: ReturnType<typeof ruleByKey> | null) {
  if (kind === 'statutory_exception') return 'gate.record_statutory_exception'
  const goodCause =
    kind === 'extension' &&
    rule?.kind === 'clock' &&
    rule.extension.allowed &&
    rule.extension.by === 'board_good_cause'
  return goodCause ? 'board.record' : 'clock.adjust'
}

async function poolRefusal(
  tx: Tx,
  clock: ClockRow,
  extendedTo: CivilDate | null,
): Promise<'extension_pool_exhausted' | null> {
  if (extendedTo === null) return null
  const days = daysBetween(clock.currentDue as CivilDate, extendedTo)
  const owner = { kind: clock.caseKind, id: clock.caseId }
  return await poolProblem(tx, owner, { ruleKeys: [clock.ruleKey], days })
}

export async function adjustClock(
  db: Db,
  actor: Actor,
  input: AdjustInput,
  signal: AbortSignal,
  pack: Pack = loadPack(),
): Promise<Result<{ newDue: CivilDate | null }, AdjustError>> {
  signal.throwIfAborted()
  const [clock] = await db.select().from(clocks).where(eq(clocks.id, input.clockId))
  const rule = clock === undefined ? null : ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
  const capability = capabilityFor(input.kind, rule)
  if (!(await hasCapability(db, actor.userId, capability, signal))) return err('forbidden')
  const reason = input.reason.trim()
  if (reason === '') return err('reason_required')
  if (clock === undefined || rule?.kind !== 'clock') return err('not_found')
  if (clock.status !== 'running' && clock.status !== 'overdue') return err('clock_not_open')
  if (clock.currentDue === null && input.kind !== 'waiver') return err('no_due_date')
  const ruleError = checkAdjustment(rule, input)
  if (ruleError !== null) return err(ruleError)
  const citation = input.legalAuthority?.citation.trim() ?? ''
  const explanation = input.legalAuthority?.explanation.trim() ?? ''
  if (input.kind === 'statutory_exception' && (citation === '' || explanation === '')) {
    return err('authority_required')
  }
  if (input.days !== undefined && !daysInRange(input.days)) return err('days_out_of_range')
  const movesDue = input.kind !== 'waiver'
  if (movesDue && input.newDue === undefined && input.days === undefined) {
    return err('due_required')
  }
  return await transactionResult<{ newDue: CivilDate | null }, AdjustError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const [fresh] = await tx.select().from(clocks).where(eq(clocks.id, input.clockId)).for('update')
    if (fresh === undefined) return err('not_found')
    if (fresh.currentDue === null && input.kind !== 'waiver') return err('no_due_date')
    if (!(await evidenceBelongs(tx, input.evidenceDocumentId, fresh))) {
      return err('consent_evidence_required')
    }
    if (fresh.status !== 'running' && fresh.status !== 'overdue') return err('clock_not_open')
    const newDue =
      input.newDue ??
      (input.days === undefined ? null : addDays(fresh.currentDue as CivilDate, input.days))
    const pool = await poolRefusal(tx, fresh, input.kind === 'extension' ? newDue : null)
    if (pool !== null) return err(pool)
    await recordAdjustment(
      tx,
      actor,
      fresh,
      {
        kind: input.kind,
        days: input.days ?? null,
        newDue: movesDue ? newDue : null,
        reason,
        legalAuthority:
          input.kind === 'statutory_exception' ? { citation, explanation } : undefined,
        applicantConsent: input.applicantConsent,
        evidenceDocumentId: input.evidenceDocumentId,
        stopsClock: input.kind === 'waiver',
      },
      signal,
    )
    return ok({ newDue: movesDue ? newDue : null })
  })
}
