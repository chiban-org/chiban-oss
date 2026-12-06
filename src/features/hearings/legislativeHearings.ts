import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, type LegislativeHearingRow, legislativeHearings } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import {
  hasLegislativeAction,
  requestCheck,
} from '@/features/mapAmendments/legislativeActionChecks'
import { transmittalOf } from '@/features/mapAmendments/transmittal'
import { carryProofs } from '@/features/notices/carryProofs'
import { type DeriveError, deriveNoticeItems } from '@/features/notices/deriveItems'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { runnerHearingGate } from './legislativeHearingGate'

export interface CouncilHearingTimePlace {
  startsAtMinute: number | null
  location: string | null
}

export interface CouncilHearing {
  legislativeHearingId: string
  noticeSetId: string
}

export type MoveCouncilHearingError = DeriveError | 'forbidden' | 'invalid_state' | 'no_change'
export type HeldCouncilHearingError =
  | 'forbidden'
  | 'not_found'
  | 'invalid_state'
  | 'future_date'
  | 'held_on_other_date'

const CHANNELS_STATING_TIME_AND_PLACE = [
  'verified_mail',
  'certified_mail',
  'first_class_mail',
  'newspaper',
  'on_property_sign',
]

async function lockApplication(tx: Tx, applicationId: string): Promise<void> {
  await lockClosuresShared(tx)
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
}

export async function hearingGateOf(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<Result<null, 'not_transmitted' | 'no_request' | 'already_acted'>> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  const board = app === null ? null : legislativeBoardOf(app)
  const runner =
    board === null ? null : await runnerHearingGate(tx, applicationId, board, new Date())
  if (runner !== null) return runner
  if ((await transmittalOf(tx, applicationId)) === null) return err('not_transmitted')
  if (!(await requestCheck(tx, applicationId)).ok) return err('no_request')
  if (await hasLegislativeAction(tx, applicationId)) return err('already_acted')
  return ok(null)
}

async function insertCouncilHearing(
  tx: Tx,
  actor: Actor,
  input: { applicationId: string; hearingOn: CivilDate } & CouncilHearingTimePlace,
  signal: AbortSignal,
): Promise<Result<CouncilHearing, DeriveError>> {
  const id = randomUUID()
  const derived = await deriveNoticeItems(
    tx,
    {
      subjectKind: 'legislative_hearing',
      subjectId: id,
      applicationId: input.applicationId,
      anchorDate: input.hearingOn,
      stage: 'before_legislative_hearing',
    },
    signal,
  )
  if (!derived.ok) return derived
  await tx.insert(legislativeHearings).values({
    id,
    applicationId: input.applicationId,
    hearingOn: input.hearingOn,
    startsAtMinute: input.startsAtMinute,
    location: input.location,
    status: 'scheduled',
    noticeSetId: derived.value.setId,
    recordedBy: actor.userId,
  })
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'map_amendment.council_hearing',
      entityType: 'application',
      entityId: input.applicationId,
      after: {
        legislativeHearingId: id,
        hearingOn: input.hearingOn,
        startsAtMinute: input.startsAtMinute,
        location: input.location,
      },
    },
    signal,
  )
  return ok({ legislativeHearingId: id, noticeSetId: derived.value.setId })
}

async function lockCouncilHearing(tx: Tx, id: string): Promise<LegislativeHearingRow | null> {
  const [row] = await tx.select().from(legislativeHearings).where(eq(legislativeHearings.id, id))
  if (row === undefined) return null
  await lockApplication(tx, row.applicationId)
  const [fresh] = await tx
    .select()
    .from(legislativeHearings)
    .where(eq(legislativeHearings.id, id))
    .for('update')
  return fresh ?? null
}

export async function scheduleLegislativeHearing(
  db: Db,
  actor: Actor,
  input: { applicationId: string; hearingOn: CivilDate; startsAtMinute: number; location: string },
  signal: AbortSignal,
): Promise<
  Result<
    CouncilHearing,
    DeriveError | 'forbidden' | 'not_transmitted' | 'no_request' | 'already_acted'
  >
> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<
    CouncilHearing,
    DeriveError | 'not_transmitted' | 'no_request' | 'already_acted'
  >(db, async (tx) => {
    await lockApplication(tx, input.applicationId)
    const gate = await hearingGateOf(tx, input.applicationId, signal)
    if (!gate.ok) return gate
    return await insertCouncilHearing(tx, actor, input, signal)
  })
}

export async function moveLegislativeHearing(
  db: Db,
  actor: Actor,
  input: {
    legislativeHearingId: string
    hearingOn: CivilDate
    startsAtMinute: number
    location: string
  },
  signal: AbortSignal,
): Promise<Result<CouncilHearing, MoveCouncilHearingError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<CouncilHearing, MoveCouncilHearingError>(db, async (tx) => {
    const current = await lockCouncilHearing(tx, input.legislativeHearingId)
    if (current === null) return err('not_found')
    if (current.status !== 'scheduled') return err('invalid_state')
    const timeOrPlaceChanged =
      input.startsAtMinute !== current.startsAtMinute || input.location !== current.location
    if (!timeOrPlaceChanged && input.hearingOn === current.hearingOn) return err('no_change')
    const made = await insertCouncilHearing(
      tx,
      actor,
      {
        applicationId: current.applicationId,
        hearingOn: input.hearingOn,
        startsAtMinute: input.startsAtMinute,
        location: input.location,
      },
      signal,
    )
    if (!made.ok) return made
    await carryProofs(tx, {
      fromSetId: current.noticeSetId,
      toSetId: made.value.noticeSetId,
      actorUserId: actor.userId,
      exceptChannels: timeOrPlaceChanged ? CHANNELS_STATING_TIME_AND_PLACE : [],
    })
    await tx
      .update(legislativeHearings)
      .set({ status: 'moved', movedTo: made.value.legislativeHearingId })
      .where(eq(legislativeHearings.id, current.id))
    return made
  })
}

export async function markLegislativeHearingHeld(
  db: Db,
  actor: Actor,
  input: { legislativeHearingId: string; heldOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, HeldCouncilHearingError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.heldOn, now, signal)) return err('future_date')
  return await transactionResult<void, HeldCouncilHearingError>(db, async (tx) => {
    const current = await lockCouncilHearing(tx, input.legislativeHearingId)
    if (current === null) return err('not_found')
    if (current.status !== 'scheduled') return err('invalid_state')
    if (input.heldOn !== current.hearingOn) return err('held_on_other_date')
    await tx
      .update(legislativeHearings)
      .set({ status: 'held', heldOn: input.heldOn })
      .where(eq(legislativeHearings.id, current.id))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'map_amendment.council_hearing_held',
        entityType: 'application',
        entityId: current.applicationId,
        after: { legislativeHearingId: current.id, heldOn: input.heldOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
