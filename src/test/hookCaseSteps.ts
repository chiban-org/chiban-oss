import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import {
  appealNodes,
  applications,
  auditLog,
  clockAdjustments,
  clockPauses,
  clocks,
  notificationOutbox,
  recordEvents,
} from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef, MoveError, MoveRecord } from '@/features/lifecycle/runner/types'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { openHookCase } from '@/test/hookWorld'
import { type LifecycleWorld, moveBy, sweep } from '@/test/lifecycleFixtures'
import type { Result } from '@/types/result'

export interface StepOptions {
  now?: Date
  payload?: Record<string, unknown>
  decidedBy?: DeciderRef
}

export interface FireOptions {
  runOn?: string
  withUnpricedApprovalFee?: boolean
  withApprovalFee?: boolean
}

const APPROVAL_NEEDS_LIST = {
  ...BOARD_FEES,
  lines: [
    ...BOARD_FEES.lines,
    {
      code: 'approval',
      label: 'Approval fee',
      due: 'at_approval',
      expr: {
        op: 'per_unit',
        source: { kind: 'count_of', what: 'abutters_on_issued_list' },
        centsPerUnit: 1000,
      },
    },
  ],
}

const APPROVAL_FLAT = {
  ...BOARD_FEES,
  lines: [
    ...BOARD_FEES.lines,
    {
      code: 'approval',
      label: 'Approval fee',
      due: 'at_approval',
      expr: { op: 'flat', cents: 5000 },
    },
  ],
}

export async function publishApprovalFee(db: Db, world: LifecycleWorld): Promise<void> {
  await saveAndPublish(db, world.admin, 'fee_schedule', 'board-fees', APPROVAL_FLAT)
}

export async function publishUnpricedApprovalFee(db: Db, world: LifecycleWorld): Promise<void> {
  await saveAndPublish(db, world.admin, 'fee_schedule', 'board-fees', APPROVAL_NEEDS_LIST)
}

function dayBefore(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() - days)
  return at.toISOString().slice(0, 10)
}

function dayAfter(date: string): string {
  return dayBefore(date, -1)
}

export function hookSteps(db: Db, world: LifecycleWorld) {
  const tryMove = async (ref: CaseRef, key: string, date: string, options: StepOptions = {}) =>
    await moveBy(
      db,
      world,
      {
        recordedBy: world.staff,
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(options.decidedBy === undefined ? {} : { decidedBy: options.decidedBy }),
      },
      { ref, transitionKey: key, payload: options.payload ?? {}, effectiveOn: date },
    )

  async function moveOn(ref: CaseRef, key: string, date: string, options: StepOptions = {}) {
    const result = await tryMove(ref, key, date, options)
    if (!result.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `move ${key} refused: ${result.error}`)
    }
    return result.value
  }

  async function fireByLaw(key: string, dueOn: string, options: FireOptions = {}) {
    if (options.withUnpricedApprovalFee === true) await publishUnpricedApprovalFee(db, world)
    if (options.withApprovalFee === true) await publishApprovalFee(db, world)
    const ref = await openHookCase(db, world, dayBefore(dueOn, 30))
    await moveOn(ref, 'open_case', dayBefore(dueOn, 30))
    await sweep(db, options.runOn ?? dayAfter(dueOn))
    const moves = await caseTransitionsFor(db, ref)
    return { ref, key, moveId: moves.find((m) => m.transitionKey === key)?.id ?? '' }
  }

  async function firedGrant(dueOn: string, options: FireOptions = {}) {
    const fired = await fireByLaw('by_law_grant', dueOn, options)
    const [node] = await db
      .select({ id: appealNodes.id })
      .from(appealNodes)
      .where(eq(appealNodes.caseTransitionId, fired.moveId))
    return { ...fired, nodeId: node?.id ?? '' }
  }

  return {
    tryMove,
    moveOn,
    fireByLaw,
    firedGrant,
    async clockOf(ref: CaseRef, ruleKey: string) {
      const row = (await clocksForCase(db, ref)).filter((c) => c.ruleKey === ruleKey).at(-1)
      return row === undefined ? null : { status: row.status, currentDue: row.currentDue }
    },
    async clockRows(ref: CaseRef, ruleKey: string) {
      return (await clocksForCase(db, ref))
        .filter((c) => c.ruleKey === ruleKey)
        .map((c) => ({ startDate: c.startDate, currentDue: c.currentDue, status: c.status }))
    },
    async adjustmentsOf(ref: CaseRef, ruleKey: string) {
      return await db
        .select({ kind: clockAdjustments.kind, days: clockAdjustments.days })
        .from(clockAdjustments)
        .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
        .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)))
    },
    async rowOf(ref: CaseRef) {
      const [row] = await db.select().from(applications).where(eq(applications.id, ref.id))
      return row
    },
    async movesOf(ref: CaseRef) {
      return (await caseTransitionsFor(db, ref)).map((t) => ({
        transitionKey: t.transitionKey,
        effectiveOn: t.effectiveOn,
        firedOn: t.firedOn,
        recordedOn: t.recordedAt.toISOString().slice(0, 10),
        supersededBy: t.supersededBy,
        decidedBy: t.decidedBy,
        recordedBy: t.recordedBy,
      }))
    },
    async auditActions(ref: CaseRef) {
      return (
        await db
          .select({ action: auditLog.action })
          .from(auditLog)
          .where(eq(auditLog.entityId, ref.id))
      ).map((a) => a.action)
    },
    async queuedEvents(ref: CaseRef) {
      return (
        await db
          .select({ event: notificationOutbox.event })
          .from(notificationOutbox)
          .where(eq(notificationOutbox.applicationId, ref.id))
      ).map((r) => r.event)
    },
    async recordEventKinds(ref: CaseRef) {
      return (
        await db
          .select({ kind: recordEvents.kind })
          .from(recordEvents)
          .where(eq(recordEvents.applicationId, ref.id))
      ).map((r) => r.kind)
    },
    async stoppedWithoutWaiverOrPause(ref: CaseRef) {
      const out: string[] = []
      for (const clock of (await clocksForCase(db, ref)).filter((c) => c.status === 'stopped')) {
        const waived = await db
          .select({ id: clockAdjustments.id })
          .from(clockAdjustments)
          .where(and(eq(clockAdjustments.clockId, clock.id), eq(clockAdjustments.kind, 'waiver')))
        const pauses = await db.select().from(clockPauses).where(eq(clockPauses.clockId, clock.id))
        if (waived.length === 0 && pauses.every((p) => p.resumedOn !== null))
          out.push(clock.ruleKey)
      }
      return out
    },
  }
}

export type HookSteps = ReturnType<typeof hookSteps>
export type MoveAttempt = Result<MoveRecord, MoveError>
