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
import type { ConfigPins } from '@/features/config/bindings'
import type { ApplicationMoveRequest } from '@/features/lifecycle/kinds/applicationMoves'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { bookScheduledSlot } from '@/test/inspectionSlots'
import { releaseAppealHold, suspendByMove } from '@/test/moveByTarget'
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

type PurposeMove = Exclude<MoveName, keyof typeof HOLD_MOVES>

const HOLD_MOVES = { suspend: 'place', resume: 'release' } as const

const isHoldMove = (move: MoveName): move is keyof typeof HOLD_MOVES =>
  Object.hasOwn(HOLD_MOVES, move)

const REQUESTS: Readonly<Record<PurposeMove, Pick<ApplicationMoveRequest, 'purpose'>>> = {
  complete: { purpose: 'complete' },
  decide: { purpose: 'decide' },
  issue: { purpose: 'issue' },
  close: { purpose: 'close' },
  revoke: { purpose: 'revoke' },
  withdraw: { purpose: 'withdraw' },
  expire: { purpose: 'expire' },
}

const EXTRA: Partial<Record<MoveName, Partial<ApplicationMoveRequest>>> = {
  decide: { outcome: 'approved' },
  close: { closureReason: 'final_inspection_passed' },
  revoke: { closureReason: 'revoked_under_hold' },
}

const BY_SYSTEM: readonly MoveName[] = ['expire']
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
  const beforeFiling = new Map<string, Set<string>>()

  async function auditIds(id: string): Promise<Set<string>> {
    const rows = await db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(eq(auditLog.entityId, id))
    return new Set(rows.map((r) => r.id))
  }

  async function newCase(): Promise<string> {
    const made = await makeApplication(db, world, {}, at('2027-03-01'), PARITY_TYPE)
    beforeFiling.set(made.applicationId, await auditIds(made.applicationId))
    await fileApplication(db, world, made.applicationId, '2027-03-01')
    return made.applicationId
  }

  async function bookInspection(id: string): Promise<void> {
    await bookScheduledSlot(db, id, world.staff.userId)
  }

  async function holdStep(id: string, move: keyof typeof HOLD_MOVES, on: string): Promise<void> {
    if (move === 'suspend') await suspendByMove(db, id, on as CivilDate)
    else await releaseAppealHold(db, id, on as CivilDate, world.staff)
  }

  async function play(id: string, story: string): Promise<void> {
    for (const step of STORIES[story] ?? []) {
      if (BOOKS_INSPECTION.test(story) && BOOKING_MOVES.includes(step.move))
        await bookInspection(id)
      const actor = BY_SYSTEM.includes(step.move) ? SYSTEM_ACTOR : world.staff
      if (isHoldMove(step.move)) {
        await holdStep(id, step.move, step.on)
        continue
      }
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
    }
  }

  async function runPinned(story: string): Promise<string> {
    const pinned = await newCase()
    await play(pinned, story)
    return pinned
  }

  return {
    runPinned,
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
      const unfiled = beforeFiling.get(id) ?? new Set<string>()
      return (
        await db
          .select({ id: auditLog.id, action: auditLog.action })
          .from(auditLog)
          .where(eq(auditLog.entityId, id))
      )
        .filter((a) => !unfiled.has(a.id))
        .map((a) => a.action)
        .sort()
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
