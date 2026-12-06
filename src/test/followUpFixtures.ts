import { and, asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, clocks, hearings } from '@/db/schema'
import type { ClosureReason } from '@/features/applications/closureReasons'
import type { Actor } from '@/features/auth/actor'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { followUpRuleKeys } from '@/features/clocks/followUpKeys'
import { startClocksFor } from '@/features/clocks/startClocks'
import { parseConditions } from '@/features/decisions/formParsing'
import { recordDecision } from '@/features/decisions/recordDecision'
import { moveApplication as moveByPurpose } from '@/features/lifecycle/kinds/applicationMoves'
import { type MoveTarget, requireTargetMove } from '@/features/lifecycle/kinds/targetPurpose'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { DecisionOutcome, StatePack } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import {
  BOARD_FIXTURE_NOW,
  type BoardWorld,
  boardTypeBody,
  setupBoardWorld,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { HEARING_DATE, heldXxHearing, VOTES } from '@/test/deliveryFixtures'
import { XX_FOLLOW_UPS, XX_REZONING_KEY } from '@/test/packs/xx/followUps'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const LATER_THAN_EVERY_FIXTURE_DECISION = '2027-09-01' as CivilDate

export const FOLLOW_UP_NOW = new Date('2027-03-02T15:00:00Z')

let current: { db: Db; world: BoardWorld } | null = null

export function followUpContext(): { db: Db; world: BoardWorld } {
  if (current === null) throw new AppError(ErrorIds.DB_INVARIANT, 'setupFollowUpWorld has not run')
  return current
}

async function publishType(key: string, classification: string, pack: StatePack): Promise<void> {
  const { db, world } = followUpContext()
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    key,
    boardTypeBody(classification, key, key, {}, pack),
  )
}

export async function setupFollowUpWorld(
  pack: StatePack = XX_FOLLOW_UPS,
): Promise<{ handle: TestDb; world: BoardWorld }> {
  setActivePackForTest(pack)
  const handle = await makeTestDb()
  const world = await setupBoardWorld(handle.db, {
    pack,
    classificationKey: 'xx.board_variance',
    zbaMeetings: [HEARING_DATE],
  })
  current = { db: handle.db, world }
  await publishType('VARF', 'xx.board_variance', pack)
  await publishType('REZ', XX_REZONING_KEY, pack)
  return { handle, world }
}

async function recordHeldDecision(
  applicationId: string,
  outcome: DecisionOutcome,
  on: CivilDate,
): Promise<boolean> {
  const { db, world } = followUpContext()
  const ref = { kind: 'application', id: applicationId } as const
  const [hearing] = await db
    .select({ id: hearings.id })
    .from(hearings)
    .where(and(eq(hearings.applicationId, applicationId), eq(hearings.status, 'held')))
  const row = await loadCaseRow(db, ref)
  if (hearing === undefined || row === null || !['intake', 'open'].includes(row.stateCategory)) {
    return false
  }
  const denied = outcome === 'denied'
  const decided = await recordDecision(
    db,
    world.staff,
    {
      applicationId,
      hearingId: hearing.id,
      votedOn: on,
      outcome,
      motion: 'Move the decision.',
      votes: VOTES,
      findings: 'Findings of fact.',
      ...(denied ? { reasonsForDisapproval: 'The criteria are not met.' } : {}),
      ...(outcome === 'approved_with_conditions'
        ? { conditions: parseConditions('Plant a buffer along the east line.') }
        : {}),
    },
    signal,
    new Date(`${on}T16:00:00Z`),
  )
  if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, `decision: ${JSON.stringify(decided)}`)
  return true
}

export async function finalAction(
  applicationId: string,
  outcome: DecisionOutcome,
  on: CivilDate,
): Promise<void> {
  const { db } = followUpContext()
  if (await recordHeldDecision(applicationId, outcome, on)) return
  await db.transaction((tx) =>
    startClocksFor(tx, applicationId, 'final_action_taken', on, signal, {
      outcome,
    }),
  )
}

async function appIn(
  typeKey: string,
  state: string,
  outcome: DecisionOutcome,
  finalOn: CivilDate,
): Promise<string> {
  const { db, world } = followUpContext()
  const patch = state === 'issued' ? { state, issuedOn: finalOn } : { state }
  const made = await makeApplication(db, world, patch, FOLLOW_UP_NOW, typeKey)
  await finalAction(made.applicationId, outcome, finalOn)
  return made.applicationId
}

export async function decidedApp(
  typeKey: string,
  outcome: DecisionOutcome,
  finalOn: CivilDate,
): Promise<string> {
  return await appIn(typeKey, 'decided', outcome, finalOn)
}

export async function issuedApp(
  typeKey: string,
  outcome: DecisionOutcome,
  finalOn: CivilDate,
): Promise<string> {
  return await appIn(typeKey, 'issued', outcome, finalOn)
}

export interface MoveInput {
  applicationId: string
  to: MoveTarget
  onDate?: CivilDate
  closureReason?: ClosureReason
  cutover?: boolean
  holdId?: string
}

export async function moveApplication(db: Db, actor: Actor, input: MoveInput): Promise<void> {
  const { applicationId } = input
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ rowVersion: applications.rowVersion, state: applications.state })
      .from(applications)
      .where(eq(applications.id, applicationId))
    const { to, onDate, cutover, ...rest } = input
    const resuming = to === 'issued' && row?.state === 'suspended'
    const moved = await moveByPurpose(
      tx,
      actor,
      {
        ...rest,
        ...(resuming ? { purpose: 'resume' as const } : requireTargetMove(to, input.closureReason)),
        effectiveOn: onDate ?? LATER_THAN_EVERY_FIXTURE_DECISION,
        ...(cutover === true ? { cutover } : {}),
        expectedRowVersion: row?.rowVersion ?? 0,
      },
      signal,
      new Date(`${onDate ?? LATER_THAN_EVERY_FIXTURE_DECISION}T15:00:00Z`),
    )
    if (!moved.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `move failed: ${JSON.stringify(moved.error)}`)
    }
  })
}

export async function moveTo(
  applicationId: string,
  to: MoveTarget,
  extra: Partial<MoveInput> = {},
): Promise<void> {
  const { db, world } = followUpContext()
  await moveApplication(db, world.staff, { ...extra, applicationId, to })
}

export async function followUpClocks(applicationId: string) {
  const { db } = followUpContext()
  const keys = new Set(followUpRuleKeys())
  const rows = await db
    .select()
    .from(clocks)
    .where(clocksOfApplication(applicationId))
    .orderBy(asc(clocks.createdAt))
  return rows.filter((c) => keys.has(c.ruleKey))
}

const VARIANCE_TYPE_KEYS = ['VWA', 'VWB', 'VWC', 'VWD']
let varianceTypes = 0

export async function decidedVariance(pack: StatePack): Promise<string> {
  const { db, world } = followUpContext()
  setActivePackForTest(pack)
  const typeKey = VARIANCE_TYPE_KEYS[varianceTypes % VARIANCE_TYPE_KEYS.length] ?? 'VWA'
  varianceTypes += 1
  await publishType(typeKey, 'xx.board_variance', pack)
  const held = await heldXxHearing(db, world, typeKey)
  const decided = await recordDecision(
    db,
    world.staff,
    {
      ...held,
      votedOn: HEARING_DATE as CivilDate,
      outcome: 'approved',
      motion: 'Approve.',
      votes: VOTES,
      findings: 'Meets each criterion.',
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
  if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'variance not decided')
  return held.applicationId
}
