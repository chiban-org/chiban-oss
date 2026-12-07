import { randomUUID } from 'node:crypto'
import type { Tx } from '@/db/client'
import { hearings } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import { applicationsServedBy } from '@/features/hearings/caseOwner'
import type { HearingKind, ScheduleError } from '@/features/hearings/hearings'
import { lockOwnerAfterMembers } from '@/features/hearings/memberLocks'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { deriveCaseNoticeItems } from '@/features/notices/caseNotices'
import { rolesMissingFromNotices } from '@/features/notices/requiredRecipients'
import type { BoardKind } from '@/features/packs/schema'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface CaseHearingInput {
  owner: CaseRef
  meetingId: string
  kind: HearingKind
}

export async function boardsHearing(tx: Tx, members: readonly string[], signal: AbortSignal) {
  const boards = new Set<BoardKind>()
  for (const id of members) {
    const app = await loadApplicationContext(tx, id, signal)
    const board = app === null ? null : boardOfApplication(app)
    if (board !== null) boards.add(board)
  }
  return boards
}

async function openOwner(tx: Tx, owner: CaseRef): Promise<Result<string[], ScheduleError>> {
  const row = await lockOwnerAfterMembers(tx, owner)
  if (row === null) return err('not_found')
  if (TERMINAL_CATEGORIES.some((c) => c === row.stateCategory)) return err('invalid_state')
  const members = await applicationsServedBy(tx, owner)
  return members.length === 0 ? err('invalid_state') : ok(members)
}

export async function scheduleCaseHearingTx(
  tx: Tx,
  actor: Actor,
  input: CaseHearingInput,
  signal: AbortSignal,
): Promise<Result<{ hearingId: string }, ScheduleError>> {
  const opened = await openOwner(tx, input.owner)
  if (!opened.ok) return opened
  if (input.kind !== 'public_hearing') return err('invalid_state')
  const meeting = await getMeeting(tx, input.meetingId, signal)
  if (meeting === null) return err('not_found')
  if (!(await boardsHearing(tx, opened.value, signal)).has(meeting.boardKind)) {
    return err('wrong_board')
  }
  if (meeting.status === 'cancelled') return err('meeting_cancelled')
  const hearingId = randomUUID()
  const derived = await deriveCaseNoticeItems(
    tx,
    {
      owner: input.owner,
      applicationIds: opened.value,
      subjectKind: 'hearing',
      subjectId: hearingId,
      anchorDate: meeting.meetingDate as CivilDate,
      stage: 'before_hearing',
    },
    signal,
  )
  if (!derived.ok) return err(derived.error)
  await tx.insert(hearings).values({
    id: hearingId,
    caseKind: input.owner.kind,
    caseId: input.owner.id,
    applicationId: null,
    meetingId: meeting.id,
    kind: input.kind,
    noticeSetId: derived.value.setId,
    createdBy: actor.userId,
  })
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'hearing.schedule',
      entityType: input.owner.kind,
      entityId: input.owner.id,
      after: { hearingId, meetingId: meeting.id, kind: input.kind, members: opened.value },
    },
    signal,
  )
  return ok({ hearingId })
}

export async function rolesMissingForMembers(
  tx: Tx,
  input: { members: readonly string[]; setId: string },
  signal: AbortSignal,
): Promise<string[]> {
  const missing = new Set<string>()
  for (const applicationId of input.members) {
    const roles = await rolesMissingFromNotices(
      tx,
      { applicationId, setId: input.setId, stage: 'before_hearing' },
      signal,
    )
    for (const role of roles) missing.add(role)
  }
  return [...missing]
}
