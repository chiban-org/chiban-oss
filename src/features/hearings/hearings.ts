import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, hearings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { type AcceptanceError, setAcceptanceMeetingTx } from '@/features/boards/acceptance'
import { type BoardAcceptanceStep, boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import { boardForKind } from '@/features/boards/townBoards'
import { startHearingScheduledClocks } from '@/features/clocks/triggeredClocks'
import type { GateResult } from '@/features/gates/evaluateGates'
import { type CaseHearingInput, scheduleCaseHearingTx } from '@/features/hearings/caseHearings'
import {
  hearingBoardByFact,
  holdsResolvedHearingAuthority,
} from '@/features/hearings/hearingAuthority'
import { openZbaHearing } from '@/features/hearings/openHearing'
import { isFiledIntake } from '@/features/lifecycle/applicationStanding'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { BoardKind } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type HearingKind = 'submission_and_hearing' | 'public_hearing' | 'rehearing'

export type ScheduleError =
  | 'forbidden'
  | 'not_found'
  | 'wrong_board'
  | 'not_submitted'
  | 'meeting_cancelled'
  | 'invalid_state'
  | 'no_issued_list'
  | 'determination_missing'
  | 'property_location_missing'
  | 'list_out_of_date'
  | 'list_missing_required_recipient'
  | { noBoard: BoardKind }
  | { filedTooLate: { lastFilingDay: CivilDate; earliestMeeting: CivilDate | null } }
  | { gateBlocked: GateResult[] }

function acceptanceFailure(error: AcceptanceError): ScheduleError {
  if (error === 'not_submitted' || error === 'meeting_cancelled') return error
  return error
}

async function bringToHearing(
  tx: Tx,
  actor: Actor,
  input: { applicationId: string; meetingId: string; kind: HearingKind; hearingId: string },
  app: Pick<ApplicationContext, 'state' | 'stateCategory'>,
  step: BoardAcceptanceStep | null,
  signal: AbortSignal,
  now: Date,
): Promise<Result<void, ScheduleError>> {
  if (app.stateCategory === 'open') {
    return input.kind === 'submission_and_hearing' ? err('invalid_state') : ok(undefined)
  }
  if (!isFiledIntake(app) || step === 'staff') return err('invalid_state')
  if (step !== 'board_vote') return await openZbaHearing(tx, actor, input, signal, now)
  if (input.kind !== 'submission_and_hearing') return err('invalid_state')
  const set = await setAcceptanceMeetingTx(tx, actor, input, signal)
  return set.ok ? ok(undefined) : err(acceptanceFailure(set.error))
}

type ApplicationHearingInput = { applicationId: string; meetingId: string; kind: HearingKind }

async function scheduleApplicationHearingTx(
  tx: Tx,
  actor: Actor,
  input: ApplicationHearingInput,
  signal: AbortSignal,
  now: Date,
): Promise<Result<{ hearingId: string }, ScheduleError>> {
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  const boardKind = (await hearingBoardByFact(tx, app, signal)) ?? boardOfApplication(app)
  if (boardKind === null) return err('wrong_board')
  if ((await boardForKind(tx, boardKind, signal)) === null) return err({ noBoard: boardKind })
  const meeting = await getMeeting(tx, input.meetingId, signal)
  if (meeting === null) return err('not_found')
  if (meeting.boardKind !== boardKind) return err('wrong_board')
  if (meeting.status === 'cancelled') return err('meeting_cancelled')
  const hearingId = randomUUID()
  const derived = await deriveNoticeItems(
    tx,
    {
      subjectKind: 'hearing',
      subjectId: hearingId,
      applicationId: app.id,
      anchorDate: meeting.meetingDate as CivilDate,
      stage: 'before_hearing',
    },
    signal,
  )
  if (!derived.ok) return err(derived.error)
  if (!(await holdsResolvedHearingAuthority(tx, app, boardKind, signal))) {
    return err('invalid_state')
  }
  await tx.insert(hearings).values({
    id: hearingId,
    caseKind: 'application',
    caseId: app.id,
    applicationId: app.id,
    meetingId: meeting.id,
    kind: input.kind,
    noticeSetId: derived.value.setId,
    createdBy: actor.userId,
  })
  const brought = await bringToHearing(
    tx,
    actor,
    { ...input, hearingId },
    app,
    boardAcceptanceStep(app),
    signal,
    now,
  )
  if (!brought.ok) return brought
  if (input.kind !== 'rehearing') await startHearingScheduledClocks(tx, app.id, signal)
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'hearing.schedule',
      entityType: 'application',
      entityId: app.id,
      after: { hearingId, meetingId: meeting.id, kind: input.kind },
    },
    signal,
  )
  return ok({ hearingId })
}

export async function scheduleCaseHearing(
  db: Db,
  actor: Actor,
  input: CaseHearingInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ hearingId: string }, ScheduleError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<{ hearingId: string }, ScheduleError>(db, async (tx) => {
    await lockClosuresShared(tx)
    if (input.owner.kind !== 'application') {
      return await scheduleCaseHearingTx(tx, actor, input, signal)
    }
    const { meetingId, kind } = input
    return await scheduleApplicationHearingTx(
      tx,
      actor,
      { applicationId: input.owner.id, meetingId, kind },
      signal,
      now,
    )
  })
}

export async function scheduleHearing(
  db: Db,
  actor: Actor,
  input: ApplicationHearingInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ hearingId: string }, ScheduleError>> {
  const owner = { kind: 'application' as const, id: input.applicationId }
  return await scheduleCaseHearing(
    db,
    actor,
    { owner, meetingId: input.meetingId, kind: input.kind },
    signal,
    now,
  )
}

export {
  type HeldError,
  markHearingHeld,
  markProperlyNoticed,
  type ProperlyNoticedError,
} from '@/features/hearings/hearingMarks'
