import { and, desc, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, expect } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { caseHolds, clocks, townCases } from '@/db/schema'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ActionResult } from '@/server/actionRunner'
import { makeApplication } from '@/test/applicationFixtures'
import {
  type BoardWorld,
  boardTypeBody,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_TOWN_CASE_PACK } from '@/test/packs/xx/townCase'
import { XX_PB_SUBDIVISION_KEY } from '@/test/packs/xx/variants'
import { postAction, submitPanelForm } from '@/test/panelForm'

export const SUB_TYPE_KEY = 'SUB'

export const tw = {} as { handle: TestDb; world: BoardWorld }

export const at = (s: string) => new Date(`${s}T16:00:00Z`)

export function townCaseWorld(): void {
  beforeEach(async () => {
    setActivePackForTest(XX_TOWN_CASE_PACK)
    const handle = await makeTestDb()
    const world = await setupBoardWorld(handle.db, {
      pack: XX_TOWN_CASE_PACK,
      classificationKey: 'xx.board_variance',
    })
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      SUB_TYPE_KEY,
      boardTypeBody(XX_PB_SUBDIVISION_KEY, SUB_TYPE_KEY, SUB_TYPE_KEY, {}, XX_TOWN_CASE_PACK),
    )
    tw.handle = handle
    tw.world = world
  })
  afterEach(async () => {
    setActivePackForTest(null)
    await tw.handle.drop()
  })
}

export async function postOpenTownCase(
  action: (formData: FormData) => Promise<ActionResult>,
  lifecycleKey: string,
  filedOn: string,
  db: Db = tw.handle.db,
): Promise<ActionResult> {
  return await postAction(
    db,
    tw.world.admin,
    action,
    { subject: 'Curative amendment challenge', applicantName: '', filedOn, lifecycleKey },
    at(filedOn),
  )
}

export async function latestTownCase(): Promise<CaseRef & { number: string }> {
  const [row] = await tw.handle.db
    .select({ id: townCases.id, number: townCases.number })
    .from(townCases)
    .orderBy(desc(townCases.createdAt))
    .limit(1)
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no town case')
  return { kind: 'town_case', id: row.id, number: row.number }
}

export async function townMove(
  ref: CaseRef,
  transitionKey: string,
  on: string,
  db: Db = tw.handle.db,
): Promise<ActionResult> {
  return await submitPanelForm(db, tw.world.staff, ref, transitionKey, { acted_on: on }, at(on))
}

export async function townMoved(ref: CaseRef, transitionKey: string, on: string) {
  expect(await townMove(ref, transitionKey, on)).toMatchObject({ ok: true })
}

export async function fileSubdivision(on: string): Promise<string> {
  return await submitBoardApplication(tw.handle.db, tw.world, SUB_TYPE_KEY, on)
}

export async function draftSubdivision(on: string): Promise<string> {
  return (await makeApplication(tw.handle.db, tw.world, {}, at(on), SUB_TYPE_KEY)).applicationId
}

export async function submitDraft(applicationId: string, on: string, db: Db): Promise<void> {
  const type = boardTypeBody(
    XX_PB_SUBDIVISION_KEY,
    SUB_TYPE_KEY,
    SUB_TYPE_KEY,
    {},
    XX_TOWN_CASE_PACK,
  )
  const submitted = await submitApplication(
    db,
    tw.world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(type.attestationText) },
    },
    new AbortController().signal,
    at(on),
  )
  if (!submitted.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'the subdivision was not filed')
}

export async function fileVariance(on: string): Promise<string> {
  return await submitBoardApplication(tw.handle.db, tw.world, tw.world.zbaTypeKey, on)
}

export async function activeHoldKinds(applicationId: string): Promise<string[]> {
  return (await activeHolds(tw.handle.db, { kind: 'application', id: applicationId })).map(
    (h) => h.holdKind,
  )
}

export async function holdRows(applicationId: string) {
  return await tw.handle.db
    .select()
    .from(caseHolds)
    .where(and(eq(caseHolds.caseKind, 'application'), eq(caseHolds.caseId, applicationId)))
}

export async function clocksOf(applicationId: string, ruleKey: string) {
  return await tw.handle.db
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
}

export async function townClocks(ref: CaseRef) {
  return await tw.handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id)))
}

export async function rowIsFree(table: 'applications' | 'town_cases', id: string) {
  try {
    await tw.handle.db.transaction((tx) =>
      tx.execute(sql`select id from ${sql.identifier(table)} where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}
