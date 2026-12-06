import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { clocks, documents } from '@/db/schema'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { boardPanelClocks } from '@/features/boards/panelClocks'
import { markComplete } from '@/features/building/completeness'
import { startClocksFor } from '@/features/clocks/startClocks'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { XX_AUTOMATIC_KEY, XX_REQUEST_KEY } from '@/test/packs/xx/operationOfLaw'
import { XX_OPERATION_OF_LAW_LIFECYCLES } from '@/test/packs/xx/operationOfLawLifecycles'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
export const BY_LAW_PERMIT_TYPE = 'BPX'

export type ByLawWorld = AppLifecycleWorld & { zbaTypeKey: string }

export async function setupByLawWorld(db: Db): Promise<ByLawWorld> {
  const world = await setupAppLifecycleWorld(db, XX_OPERATION_OF_LAW_LIFECYCLES)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    BY_LAW_PERMIT_TYPE,
    appTypeBody({
      key: BY_LAW_PERMIT_TYPE,
      prefix: 'BX',
      classification: 'xx.building_permit',
      bindings: [XX_AUTOMATIC_KEY],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'staff_closes',
        reviewRequired: false,
      },
    }),
  )
  return world
}

export async function filedPermit(
  db: Db,
  world: ByLawWorld,
  completedOn: string,
): Promise<CaseRef> {
  const made = await makeApplication(db, world, {}, at(completedOn), BY_LAW_PERMIT_TYPE)
  await fileApplication(db, world, made.applicationId, completedOn)
  const marked = await markComplete(
    db,
    world.staff,
    { applicationId: made.applicationId, completedDate: completedOn as CivilDate },
    signal,
    at(completedOn),
  )
  if (!marked.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `complete refused: ${JSON.stringify(marked.error)}`)
  return { kind: 'application', id: made.applicationId }
}

export async function decidedPermit(
  db: Db,
  world: ByLawWorld,
  completedOn: string,
  decidedOn: string,
): Promise<CaseRef> {
  const target = await filedPermit(db, world, completedOn)
  const moved = await applicationMover(db, world, decidedOn).move(
    target.id,
    world.staff,
    { purpose: 'decide', coreTarget: 'decided', outcome: 'approved' },
    decidedOn,
  )
  if (!moved.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `decide refused: ${JSON.stringify(moved.error)}`)
  return target
}

export async function mailNotice(
  db: Db,
  world: ByLawWorld,
  target: CaseRef,
  mailedOn: string,
): Promise<void> {
  const [doc] = await db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: target.id,
      title: 'Decision notice',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  const recorded = await recordDecisionNotice(
    db,
    world.staff,
    { applicationId: target.id, documentId: doc?.id ?? '', mailedOn: mailedOn as CivilDate },
    signal,
    at(mailedOn),
  )
  if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, `notice refused: ${recorded.error}`)
}

export async function certificationCase(
  db: Db,
  world: ByLawWorld,
  dueOn: string,
  state: 'under_review' | 'submitted' = 'under_review',
): Promise<CaseRef> {
  const made = await makeApplication(
    db,
    world,
    { state, receivedDate: '2027-04-04' },
    at('2027-04-04'),
    world.zbaTypeKey,
  )
  await db.transaction((tx) =>
    startClocksFor(
      tx,
      made.applicationId,
      'application_received',
      '2027-04-04' as CivilDate,
      signal,
    ),
  )
  const rows = await db.select().from(clocks).where(eq(clocks.caseId, made.applicationId))
  const hearing = rows.find((c) => c.ruleKey === XX_REQUEST_KEY)
  if (hearing === undefined)
    throw new AppError(ErrorIds.DB_INVARIANT, 'the hearing clock did not start')
  await db
    .update(clocks)
    .set({ computedDue: dueOn, currentDue: dueOn })
    .where(eq(clocks.id, hearing.id))
  return { kind: 'application', id: made.applicationId }
}

export async function panelOffers(db: Db, target: CaseRef): Promise<'yes' | 'no'> {
  return (await boardPanelClocks(db, target.id)).decisionOpen ? 'yes' : 'no'
}
