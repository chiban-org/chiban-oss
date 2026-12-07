import { and, asc, desc, eq, sql } from 'drizzle-orm'
import {
  recordAppealAction,
  resolveAppealAction,
} from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { appeals, applications, clockAdjustments, clocks, inspections } from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import type { StatePack } from '@/features/packs/schema'
import type { ActionResult } from '@/server/actionRunner'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from './appLifecycleWorld'
import { makeApplication } from './applicationFixtures'
import { applicationMover, at } from './applicationMoveWorld'
import { fileApplication } from './applicationParity'
import { appTypeBody, saveAndPublish } from './configFixtures'
import { XX_ISSUANCE_TYPE } from './packs/xx/issuanceAppealHold'
import { postAction } from './panelForm'

const signal = new AbortController().signal

export const ISSUANCE_BINDINGS = ['xx.bp.decision', 'xx.bp.validity', 'xx.appeal.suspension']
export const ISSUED_ON = '2027-03-01'

export async function setupIssuanceWorld(
  db: Db,
  pack: StatePack,
  bindings: string[] = ISSUANCE_BINDINGS,
): Promise<AppLifecycleWorld> {
  const world = await setupAppLifecycleWorld(db, pack)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    XX_ISSUANCE_TYPE,
    appTypeBody({
      key: XX_ISSUANCE_TYPE,
      prefix: XX_ISSUANCE_TYPE,
      classification: 'xx.building_permit',
      bindings,
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  return world
}

export async function issuedPermitOn(
  db: Db,
  world: AppLifecycleWorld,
  issuedOn: string = ISSUED_ON,
): Promise<string> {
  const made = await makeApplication(db, world, {}, at('2027-02-15'), XX_ISSUANCE_TYPE)
  await fileApplication(db, world, made.applicationId, '2027-02-15')
  const mover = applicationMover(db, world)
  const steps = [
    { purpose: 'complete', on: '2027-02-17' },
    { purpose: 'decide', on: '2027-02-24', outcome: 'approved' },
    { purpose: 'issue', on: issuedOn },
  ] as const
  for (const { on, ...request } of steps) {
    const moved = await mover.move(made.applicationId, world.staff, request, on)
    if (!moved.ok) {
      throw new AppError(
        ErrorIds.DB_INVARIANT,
        `${request.purpose}: ${JSON.stringify(moved.error)}`,
      )
    }
  }
  return made.applicationId
}

export function issuanceSteps(db: Db, world: AppLifecycleWorld) {
  function recordAppealForm(
    permit: string,
    filedOn: string,
    now: Date = at(filedOn),
    actor = world.staff,
  ): Promise<ActionResult> {
    const entries = { applicationId: permit, filedOn, appellantName: 'A. Neighbour' }
    return postAction(db, actor, recordAppealAction, entries, now)
  }
  function resolveAppealForm(
    permit: string,
    resolution: { resolvedOn: string; outcome: 'permit_upheld' | 'permit_revoked' },
    now: Date = at(resolution.resolvedOn),
    actor = world.staff,
  ): Promise<ActionResult> {
    return postAction(db, actor, resolveAppealAction, { applicationId: permit, ...resolution }, now)
  }
  return { recordAppealForm, resolveAppealForm }
}

export async function activeHoldKinds(db: Db, permit: string): Promise<string[]> {
  return (await activeHolds(db, { kind: 'application', id: permit })).map((h) => h.holdKind)
}

export async function clockOf(db: Db, permit: string, ruleKey: string) {
  const [row] = await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, permit), eq(clocks.ruleKey, ruleKey)))
    .orderBy(desc(clocks.createdAt))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no ${ruleKey} clock`)
  return row
}

export async function adjustmentsOf(db: Db, permit: string, ruleKey: string) {
  const clock = await clockOf(db, permit, ruleKey)
  return await db
    .select({
      kind: clockAdjustments.kind,
      days: clockAdjustments.days,
      reason: clockAdjustments.reason,
    })
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, clock.id))
    .orderBy(asc(clockAdjustments.createdAt))
}

export async function inspectionStatuses(db: Db, permit: string): Promise<string[]> {
  const rows = await db
    .select({ status: inspections.status })
    .from(inspections)
    .where(eq(inspections.applicationId, permit))
  return rows.map((r) => r.status)
}

export async function staffStatusLabel(
  db: Db,
  world: AppLifecycleWorld,
  permit: string,
  now: Date,
): Promise<string | null> {
  const view = await getStaffApplicationView(db, world.staff, permit, now, signal)
  return view?.status.label ?? null
}

export async function blockedReasons(
  db: Db,
  world: AppLifecycleWorld,
  move: { permit: string; transitionKey: string; now: Date },
): Promise<string[]> {
  const blocked = await blockedMoves(
    db,
    { kind: 'application', id: move.permit },
    world.staff,
    signal,
    move.now,
  )
  return blocked.find((b) => b.transitionKey === move.transitionKey)?.reasons ?? []
}

export async function permitRow(db: Db, permit: string) {
  const [row] = await db
    .select({
      number: applications.number,
      state: applications.state,
      stateCategory: applications.stateCategory,
      closureReason: applications.closureReason,
      rowVersion: applications.rowVersion,
    })
    .from(applications)
    .where(eq(applications.id, permit))
  return row
}

export async function appealCasesOf(db: Db, permit: string) {
  return await db
    .select()
    .from(appeals)
    .where(eq(appeals.applicationId, permit))
    .orderBy(asc(appeals.filedOn), asc(appeals.id))
}

export async function permitRowIsFree(db: Db, permit: string): Promise<boolean> {
  try {
    await db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${permit} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}
