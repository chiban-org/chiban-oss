import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { hearings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import { markClockMet, startClocksWhenPackUses } from '@/features/clocks/startClocks'
import { markHearingScheduledClocksMet } from '@/features/clocks/triggeredClocks'
import { classificationOfApplication } from '@/features/decisions/hearingOptional'
import { rolesMissingForMembers } from '@/features/hearings/caseHearings'
import { applicationsServedByHearing } from '@/features/hearings/caseOwner'
import { hearingApplicationId } from '@/features/hearings/hearingApplication'
import { heldOnDateError } from '@/features/hearings/heldOnDate'
import { lockHearingAfterOwner } from '@/features/hearings/lockHearing'
import { deliverHearingHeld } from '@/features/hearings/projectHearingHeld'
import type { ParticipantLine } from '@/features/lifecycle/facts/vocabulary/participantLines'
import { writeParticipants } from '@/features/lifecycle/facts/vocabulary/participants'
import { type NoticeStatusItem, noticeStatus } from '@/features/notices/noticeStatus'
import { rolesMissingFromNotices } from '@/features/notices/requiredRecipients'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { packRoles } from '@/features/packs/roles'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

type Hearing = typeof hearings.$inferSelect

async function missingRoles(tx: Tx, hearing: Hearing, signal: AbortSignal): Promise<string[]> {
  if (hearing.caseKind !== 'application') {
    const members = await applicationsServedByHearing(tx, hearing)
    return await rolesMissingForMembers(tx, { members, setId: hearing.noticeSetId }, signal)
  }
  return await rolesMissingFromNotices(
    tx,
    {
      applicationId: hearingApplicationId(hearing),
      setId: hearing.noticeSetId,
      stage: 'before_hearing',
    },
    signal,
  )
}

async function applicationHearingHeld(
  tx: Tx,
  input: { hearing: Hearing; app: ApplicationContext | null; heldOn: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const { hearing, app, heldOn } = input
  const appBoard = app === null ? null : boardOfApplication(app)
  if (app !== null && appBoard !== null && !boardBehaviour(appBoard).acceptanceBeforeHearing) {
    await markClockMet(tx, app.id, packRoles().rules.appealsHearing, heldOn, signal)
  }
  if (hearing.kind !== 'rehearing') {
    await markHearingScheduledClocksMet(tx, hearingApplicationId(hearing), heldOn, signal)
  }
  if (app?.stateCategory === 'open') {
    await startClocksWhenPackUses(tx, hearingApplicationId(hearing), 'hearing_held', heldOn, signal)
  }
}

export type ProperlyNoticedError =
  | 'forbidden'
  | 'not_found'
  | { notProperlyNoticed: NoticeStatusItem[] }
  | { missingRequiredRecipients: string[] }

export async function markProperlyNoticed(
  db: Db,
  actor: Actor,
  hearingId: string,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, ProperlyNoticedError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<void, ProperlyNoticedError>(db, async (tx) => {
    const [hearing] = await tx
      .select()
      .from(hearings)
      .where(eq(hearings.id, hearingId))
      .for('update')
    if (hearing === undefined) return err('not_found')
    const missing = await missingRoles(tx, hearing, signal)
    if (missing.length > 0) return err({ missingRequiredRecipients: missing })
    const status = await noticeStatus(tx, hearing.noticeSetId, signal)
    if (!status.properlyNoticed) {
      return err({ notProperlyNoticed: status.items.filter((i) => i.state !== 'proved_on_time') })
    }
    await tx
      .update(hearings)
      .set({ properlyNoticedAt: now, properlyNoticedBy: actor.userId })
      .where(eq(hearings.id, hearingId))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'hearing.properly_noticed',
        entityType: hearing.caseKind,
        entityId: hearing.caseId,
        after: { hearingId },
      },
      signal,
    )
    return ok(undefined)
  })
}

export type HeldError =
  | 'forbidden'
  | 'not_found'
  | 'not_properly_noticed'
  | 'before_meeting'
  | 'after_meeting'
  | 'future_date'

export async function markHearingHeld(
  db: Db,
  actor: Actor,
  input: { hearingId: string; heldOn: CivilDate; participants?: readonly ParticipantLine[] },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, HeldError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.heldOn, now, signal)) return err('future_date')
  return await transactionResult<void, HeldError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const hearing = await lockHearingAfterOwner(tx, input.hearingId)
    if (hearing === null) return err('not_found')
    if (hearing.status !== 'scheduled' || hearing.properlyNoticedAt === null) {
      return err('not_properly_noticed')
    }
    const status = await noticeStatus(tx, hearing.noticeSetId, signal)
    if (!status.properlyNoticed) return err('not_properly_noticed')
    const meeting = await getMeeting(tx, hearing.meetingId, signal)
    const app =
      hearing.caseKind === 'application'
        ? await loadApplicationContext(tx, hearingApplicationId(hearing), signal)
        : null
    const dateError =
      meeting === null
        ? null
        : heldOnDateError(
            app === null ? undefined : classificationOfApplication(app),
            input.heldOn,
            meeting.meetingDate as CivilDate,
          )
    if (dateError !== null) return err(dateError)
    await tx
      .update(hearings)
      .set({ status: 'held', heldOn: input.heldOn })
      .where(eq(hearings.id, hearing.id))
    await writeParticipants(
      tx,
      { kind: hearing.caseKind, id: hearing.caseId },
      input.participants ?? [],
      { source: 'hearing', transitionId: null, on: input.heldOn },
    )
    if (hearing.caseKind === 'application') {
      await applicationHearingHeld(tx, { hearing, app, heldOn: input.heldOn }, signal)
    } else {
      await deliverHearingHeld(tx, hearing, { heldOn: input.heldOn, now }, signal)
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'hearing.held',
        entityType: hearing.caseKind,
        entityId: hearing.caseId,
        after: { hearingId: hearing.id, heldOn: input.heldOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
