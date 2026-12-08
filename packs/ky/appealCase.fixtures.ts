import { and, desc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { appealNodes, appeals, applications, caseLinks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import {
  type ApplicationMoveRequest,
  moveApplication,
} from '@/features/lifecycle/kinds/applicationMoves'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { ActionResult } from '@/server/actionRunner'
import { type SuiteWorld, submitScenario } from '@/test/packSuite/world'
import { postAction } from '@/test/panelForm'
import { signedOffReview } from '@/test/reviewFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
export const at = (day: string) => new Date(`${day}T16:00:00Z`)
export const DAILY_JOB = { kind: 'system', job: 'clocks.daily' } as const

const buildingActions = () =>
  import('@/app/(staff)/staff/applications/[applicationId]/buildingActions')

type MoveStep = Pick<ApplicationMoveRequest, 'purpose' | 'outcome'> & { on: string }

export function kyAppealSteps(db: Db, world: SuiteWorld) {
  async function moveBy(
    applicationId: string,
    step: MoveStep,
    actor: AnyActor = world.staff,
  ): Promise<void> {
    const [row] = await db
      .select({ rowVersion: applications.rowVersion })
      .from(applications)
      .where(eq(applications.id, applicationId))
    const { on, ...request } = step
    const moved = await db.transaction((tx) =>
      moveApplication(
        tx,
        actor,
        {
          applicationId,
          expectedRowVersion: row?.rowVersion ?? 0,
          effectiveOn: d(on),
          ...request,
        },
        signal,
        at(on),
      ),
    )
    if (!moved.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `${step.purpose}: ${JSON.stringify(moved.error)}`)
    }
  }

  async function issuedPermit(issuedOn = '2027-03-01'): Promise<string> {
    const id = await submitScenario(db, world, {
      typeKey: 'BP',
      receivedOn: d('2027-02-15'),
      values: { classification: 'nonresidential' },
    })
    await moveBy(id, { purpose: 'complete', on: '2027-02-17' })
    await signedOffReview(db, world, id, signal)
    await moveBy(id, { purpose: 'decide', outcome: 'approved', on: '2027-02-24' })
    await moveBy(id, { purpose: 'issue', on: issuedOn })
    return id
  }

  async function recordAppealForm(
    permit: string,
    filedOn: string,
    extra: { routeKey?: string; noticeReceivedOn?: string } = {},
  ): Promise<ActionResult> {
    const { recordAppealAction } = await buildingActions()
    const entries = {
      applicationId: permit,
      filedOn,
      appellantName: 'A. Neighbour',
      routeKey: 'ky.issuance_appeal',
      ...extra,
    }
    return await postAction(db, world.staff, recordAppealAction, entries, at(filedOn))
  }

  async function resolveAppealForm(
    permit: string,
    resolution: { resolvedOn: string; outcome: 'permit_upheld' | 'permit_revoked' },
  ): Promise<ActionResult> {
    const { resolveAppealAction } = await buildingActions()
    const entries = { applicationId: permit, ...resolution }
    return await postAction(
      db,
      world.staff,
      resolveAppealAction,
      entries,
      at(resolution.resolvedOn),
    )
  }

  return { moveBy, issuedPermit, recordAppealForm, resolveAppealForm }
}

export async function permitRow(db: Db, id: string) {
  const [row] = await db.select().from(applications).where(eq(applications.id, id))
  return row
}

export async function lastMove(db: Db, id: string) {
  return (await caseTransitionsFor(db, { kind: 'application', id })).at(-1)
}

export async function appealsOn(db: Db, applicationId: string) {
  return await db.select().from(appeals).where(eq(appeals.applicationId, applicationId))
}

export async function nodeRow(db: Db, nodeId: string) {
  const [row] = await db.select().from(appealNodes).where(eq(appealNodes.id, nodeId))
  return row
}

export async function newestNode(db: Db, kind: (typeof appealNodes.$inferSelect)['kind']) {
  const [row] = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.kind, kind))
    .orderBy(desc(appealNodes.createdAt))
    .limit(1)
  return row
}

export async function linksTo(db: Db, applicationId: string) {
  return await db
    .select()
    .from(caseLinks)
    .where(and(eq(caseLinks.toKind, 'application'), eq(caseLinks.toId, applicationId)))
}
