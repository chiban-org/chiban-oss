import { and, asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import {
  applications,
  auditLog,
  clocks,
  inspections,
  notificationOutbox,
  recordEvents,
} from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { startClocksWhenPackUses } from '@/features/clocks/startClocks'
import type { ConfigPins } from '@/features/config/bindings'
import type { ApplicationMoveRequest } from '@/features/lifecycle/kinds/applicationMoves'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { bookScheduledSlot } from '@/test/inspectionSlots'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
export const PARITY_TYPE = 'PB'
const COMPLETED_ON = '2027-03-03'
const DECIDED_ON = '2027-03-10'
const ISSUED_ON = '2027-03-12'

type MoveName =
  | 'complete'
  | 'decide'
  | 'issue'
  | 'suspend'
  | 'resume'
  | 'close'
  | 'revoke'
  | 'withdraw'
  | 'expire'

interface Step {
  move: MoveName
  on: string
}

export const STORIES: Readonly<Record<string, readonly Step[]>> = {
  'a permit issued, suspended, resumed and closed': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'suspend', on: '2027-03-20' },
    { move: 'resume', on: '2027-04-02' },
    { move: 'close', on: '2027-05-03' },
  ],
  'an application withdrawn': [{ move: 'withdraw', on: '2027-03-05' }],
  'a permit expired by the system': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'expire', on: '2027-09-13' },
  ],
  'a permit closed with a revoking reason': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'revoke', on: '2027-05-03' },
  ],
  'suspended with an inspection booked': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'suspend', on: '2027-03-20' },
  ],
  'closed with an inspection booked': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'close', on: '2027-05-03' },
  ],
  'revoked with an inspection booked': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'revoke', on: '2027-05-03' },
  ],
  'expired with an inspection booked': [
    { move: 'complete', on: COMPLETED_ON },
    { move: 'decide', on: DECIDED_ON },
    { move: 'issue', on: ISSUED_ON },
    { move: 'expire', on: '2027-09-13' },
  ],
}

const REQUESTS: Readonly<Record<MoveName, Pick<ApplicationMoveRequest, 'purpose' | 'coreTarget'>>> =
  {
    complete: { purpose: 'complete', coreTarget: 'under_review' },
    decide: { purpose: 'decide', coreTarget: 'decided' },
    issue: { purpose: 'issue', coreTarget: 'issued' },
    suspend: { purpose: 'suspend', coreTarget: 'suspended' },
    resume: { purpose: 'resume', coreTarget: 'issued' },
    close: { purpose: 'close', coreTarget: 'closed' },
    revoke: { purpose: 'revoke', coreTarget: 'closed' },
    withdraw: { purpose: 'withdraw', coreTarget: 'withdrawn' },
    expire: { purpose: 'expire', coreTarget: 'expired' },
  }

const EXTRA: Partial<Record<MoveName, Partial<ApplicationMoveRequest>>> = {
  decide: { outcome: 'approved' },
  close: { closureReason: 'final_inspection_passed' },
  revoke: { closureReason: 'revoked_under_hold' },
}

const BY_SYSTEM: readonly MoveName[] = ['suspend', 'resume', 'expire']
const BOOKS_INSPECTION = /inspection booked/
const BOOKING_MOVES: readonly MoveName[] = ['suspend', 'expire', 'close', 'revoke']

export async function publishParityType(db: Db, world: AppLifecycleWorld): Promise<void> {
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    PARITY_TYPE,
    appTypeBody({
      key: PARITY_TYPE,
      prefix: PARITY_TYPE,
      classification: 'xx.building_permit',
      bindings: ['xx.bp.decision'],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'issuance',
        reviewRequired: false,
      },
    }),
  )
}

export async function fileApplication(
  db: Db,
  world: AppLifecycleWorld,
  id: string,
  day: string,
): Promise<void> {
  const app = await loadApplicationContext(db, id, signal)
  const filed = await submitApplication(
    db,
    world.applicant,
    {
      applicationId: id,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    at(day),
  )
  if (!filed.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `filing failed: ${JSON.stringify(filed.error)}`)
  }
}

export function parityRunner(db: Db, world: AppLifecycleWorld) {
  const mover = applicationMover(db, world)
  const filingAudit = new Map<string, Set<string>>()

  async function auditIds(id: string): Promise<Set<string>> {
    const rows = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(eq(auditLog.entityId, id))
    return new Set(rows.map((r) => r.id))
  }

  async function newCase(core: boolean): Promise<string> {
    const made = await makeApplication(db, world, {}, at('2027-03-01'), PARITY_TYPE)
    if (core) {
      await db
        .update(applications)
        .set({ lifecycleKey: null, lifecycleVersion: null })
        .where(eq(applications.id, made.applicationId))
    }
    await fileApplication(db, world, made.applicationId, '2027-03-01')
    filingAudit.set(made.applicationId, await auditIds(made.applicationId))
    return made.applicationId
  }

  async function bookInspection(id: string): Promise<void> {
    await bookScheduledSlot(db, id, world.staff.userId)
  }

  async function play(id: string, core: boolean, story: string): Promise<void> {
    for (const step of STORIES[story] ?? []) {
      if (BOOKS_INSPECTION.test(story) && BOOKING_MOVES.includes(step.move))
        await bookInspection(id)
      const actor = BY_SYSTEM.includes(step.move) ? SYSTEM_ACTOR : world.staff
      const moved = await mover.move(
        id,
        actor,
        { ...REQUESTS[step.move], ...EXTRA[step.move] },
        step.on,
      )
      if (!moved.ok)
        throw new AppError(
          ErrorIds.DB_INVARIANT,
          `${step.move} refused: ${JSON.stringify(moved.error)}`,
        )
      if (core && step.move === 'complete') {
        await db.transaction((tx) =>
          startClocksWhenPackUses(tx, id, 'application_completed', step.on as CivilDate, signal),
        )
      }
    }
  }

  async function runBoth(story: string): Promise<[string, string]> {
    const core = await newCase(true)
    const pinned = await newCase(false)
    await play(core, true, story)
    await play(pinned, false, story)
    return [core, pinned]
  }

  return {
    runBoth,
    async rowOf(id: string) {
      const [row] = await db.select().from(applications).where(eq(applications.id, id))
      return row
    },
    async clockSummary(id: string) {
      return (
        await db.select().from(clocks).where(eq(clocks.caseId, id)).orderBy(asc(clocks.ruleKey))
      ).map((c) => ({
        ruleKey: c.ruleKey,
        startDate: c.startDate,
        currentDue: c.currentDue,
        status: c.status,
      }))
    },
    async queuedEvents(id: string) {
      const rows = await db
        .select({ event: notificationOutbox.event })
        .from(notificationOutbox)
        .where(eq(notificationOutbox.applicationId, id))
        .orderBy(asc(notificationOutbox.createdAt))
      return rows.map((r) => r.event).sort()
    },
    async recordEventKinds(id: string) {
      return (
        await db
          .select({ kind: recordEvents.kind })
          .from(recordEvents)
          .where(eq(recordEvents.applicationId, id))
      )
        .map((r) => r.kind)
        .sort()
    },
    async systemEventKinds(id: string) {
      return (
        await db
          .select({ kind: recordEvents.kind })
          .from(recordEvents)
          .where(and(eq(recordEvents.applicationId, id), eq(recordEvents.recordedByKind, 'system')))
      )
        .map((r) => r.kind)
        .sort()
    },
    async auditActions(id: string) {
      const filed = filingAudit.get(id) ?? new Set<string>()
      return (
        await db
          .select({ id: auditLog.id, action: auditLog.action })
          .from(auditLog)
          .where(eq(auditLog.entityId, id))
      )
        .filter((a) => a.action === 'application.transition' && !filed.has(a.id))
        .map((a) => a.action)
    },
    async inspectionCancelReasons(id: string) {
      return (
        await db
          .select({ reason: inspections.cancelReason })
          .from(inspections)
          .where(eq(inspections.applicationId, id))
      ).map((r) => r.reason)
    },
  }
}
