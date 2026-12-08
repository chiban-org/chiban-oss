import { eq, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { createApplication } from '@/features/applications/createApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import type { ApplicationMoveRequest } from '@/features/lifecycle/kinds/applicationMoves'
import type { FactCondition } from '@/features/packs/schema'
import { createProject } from '@/features/projects/projects'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { submitPanelForm } from '@/test/panelForm'
import { makeParcel } from '@/test/parcels'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const SIDE = 0.001
const WEST = -71.5
const SOUTH = 43.5

export interface EvaluatedOn {
  moveOn: string
  now: Date
}

export async function holdsOn(
  db: Db,
  ref: CaseRef,
  cond: FactCondition,
  on: EvaluatedOn,
): Promise<boolean> {
  const ctx = await loadFactContext(db, ref, signal, {}, on.now)
  return evaluateCondition({ ...ctx, moveOn: on.moveOn as CivilDate }, cond)
}

export async function squareParcel(db: Db, column: number): Promise<string> {
  const id = await makeParcel(db, [])
  const west = WEST + column * SIDE
  await db.execute(
    sql`update parcels set geom = ST_Multi(ST_MakeEnvelope(${west}, ${SOUTH}, ${west + SIDE}, ${SOUTH + SIDE}, 4326)) where id = ${id}`,
  )
  return id
}

export function applicationsOn(db: Db, world: AppLifecycleWorld) {
  async function move(
    ref: CaseRef,
    patch: Pick<ApplicationMoveRequest, 'purpose' | 'outcome'>,
    day: string,
  ) {
    const moved = await applicationMover(db, world).move(ref.id, world.staff, patch, day)
    if (!moved.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `${patch.purpose}: ${JSON.stringify(moved.error)}`)
    }
  }

  async function draft(parcelId: string, on = '2027-01-04'): Promise<CaseRef> {
    const project = await createProject(db, world.applicant, { parcelId, title: 'Lot' }, signal)
    if (!project.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'project failed')
    const made = await createApplication(
      db,
      world.applicant,
      { projectId: project.value.projectId, applicationTypeKey: 'BP' },
      signal,
      at(on),
    )
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `application failed: ${made.error}`)
    return { kind: 'application', id: made.value.applicationId }
  }

  async function reviewed(parcelId: string, day = '2027-01-11'): Promise<CaseRef> {
    const received = addDays(day as CivilDate, -7)
    const ref = await draft(parcelId, received)
    await db
      .update(applications)
      .set({ state: 'submitted', stateCategory: 'intake', receivedDate: received })
      .where(eq(applications.id, ref.id))
    await move(ref, { purpose: 'complete' }, day)
    return ref
  }

  async function onPanel(
    ref: CaseRef,
    transitionKey: string,
    entries: Record<string, string> = {},
    day = '2027-02-15',
  ) {
    return await submitPanelForm(db, world.staff, ref, transitionKey, entries, at(day))
  }

  async function deny(ref: CaseRef, day: string) {
    await move(ref, { purpose: 'decide', outcome: 'denied' }, day)
  }

  return { draft, reviewed, onPanel, deny }
}
