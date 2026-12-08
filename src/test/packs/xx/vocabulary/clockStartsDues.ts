import { and, eq, ne } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { clocks, orderCourtSteps } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { SubjectDue } from '@/features/clocks/subjectDue'
import { subjectDueOfClock } from '@/features/clocks/subjectDueOfClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ObjectStore } from '@/features/storage/objectStore'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { uploadProof } from '@/test/enforcementServiceFixtures'
import { makeTestStore } from '@/test/objectStore'
import { type CaseWithFinding, issuedXxOrder, noticedCase } from '@/test/orderFixtures'
import { listTwoRecipients, serviceForm } from '@/test/orderServiceFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const OWNER_SERVED = '2027-02-01'
export const TENANT_SERVED = '2027-02-08'
export const JUDGMENT_ON = '2027-04-05'

export const TODAY_ANSWER_DUES = { owner: '2027-02-16', tenant: '2027-02-23' } as const
export const TODAY_APPEAL_DUE = '2027-04-20'
export const TODAY_CURE_DUE = '2027-03-11'
export const TODAY_CLOSURE_DUES = {
  answer: { closedOn: '2027-02-16', owner: '2027-02-17', tenant: '2027-02-23' },
  appeal: { closedOn: '2027-04-20', due: '2027-04-21' },
  cure: { closedOn: '2027-03-11', xx: '2027-03-12', me: '2027-03-11' },
} as const

export interface DueWorld {
  db: Db
  store: ObjectStore
  officer: Actor
  admin: Actor
  found: CaseWithFinding
  order: CaseRef
}

export async function dueWorld(db: Db): Promise<DueWorld> {
  const people = await setupEnforcementWorld(db)
  const store = (await makeTestStore()).store
  const world = { db, store, officer: people.staff }
  const found = await noticedCase(world, '2027-01-20')
  const order = await issuedXxOrder(world, found, '2027-01-26')
  return { ...world, admin: people.admin, found, order }
}

async function actions() {
  return await import('@/app/(staff)/staff/enforcement/serviceActions')
}

export async function serveTwo(w: DueWorld): Promise<{ owner: string; tenant: string }> {
  const { serviceEventAction } = await actions()
  const [owner, tenant] = await listTwoRecipients(w, w.order, '2027-01-27')
  for (const [recipientId, on] of [
    [owner, OWNER_SERVED],
    [tenant, TENANT_SERVED],
  ] as const) {
    const form = await serviceForm(w, { caseRef: w.found.ref, order: w.order, recipientId }, on)
    const served = await postAction(w.db, w.officer, serviceEventAction, form, at(on))
    if (!served.ok) throw new AppError(ErrorIds.DB_INVARIANT, `service failed: ${served.error}`)
  }
  return { owner, tenant }
}

export async function answerFor(w: DueWorld, recipientId: string, on: string) {
  const { answerAction } = await actions()
  const documentId = await uploadProof(w.db, w.store, w.officer, w.found.ref.id, 'Answer')
  return await postAction(
    w.db,
    w.officer,
    answerAction,
    { recipientId, answeredOn: on, documentId },
    at(on),
  )
}

export async function judgmentStep(w: DueWorld): Promise<string> {
  const { courtStepAction } = await actions()
  for (const [kind, on, judgmentOutcome] of [
    ['filed_with_clerk', '2027-03-01', undefined],
    ['motion_to_enforce', '2027-03-08', undefined],
    ['judgment', JUDGMENT_ON, 'affirmed'],
  ] as const) {
    const documentId = await uploadProof(
      w.db,
      w.store,
      w.officer,
      w.found.ref.id,
      'Filing',
      'court_document',
    )
    const form = {
      orderId: w.order.id,
      kind,
      occurredOn: on,
      court: 'District Court',
      docket: '2027-CV-0042',
      documentId,
      ...(judgmentOutcome === undefined ? {} : { judgmentOutcome }),
    }
    const stepped = await postAction(w.db, w.officer, courtStepAction, form, at(on))
    if (!stepped.ok) throw new AppError(ErrorIds.DB_INVARIANT, `${kind} failed: ${stepped.error}`)
  }
  const [step] = await w.db
    .select({ id: orderCourtSteps.id })
    .from(orderCourtSteps)
    .where(and(eq(orderCourtSteps.orderId, w.order.id), eq(orderCourtSteps.kind, 'judgment')))
  return step?.id ?? ''
}

export async function closeOn(db: Db, admin: Actor, closedOn: string) {
  const day = closedOn as CivilDate
  const closed = await addOneOffClosure(
    db,
    admin,
    { closedOn: day, reason: 'Storm' },
    signal,
    at('2027-01-28'),
  )
  if (!closed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `closure failed: ${closed.error}`)
  return closed.value
}

export async function insertAnswerClock(
  db: Db,
  answer: { orderId: string; recipientId: string; due: string; ruleKey: string },
): Promise<void> {
  await db.insert(clocks).values({
    caseKind: 'enforcement_order',
    caseId: answer.orderId,
    ruleKey: answer.ruleKey,
    ruleVersion: 1,
    packVersion: '1',
    startEvent: 'order_served',
    startDate: answer.due,
    lengthUnit: 'days',
    lengthValue: 20,
    countingMethod: 'stored',
    computedDue: answer.due,
    currentDue: answer.due,
    source: 'pack_rule',
    instanceKey: answer.recipientId,
  })
}

export async function instanceDueOf(db: Db, instanceKey: string): Promise<SubjectDue | null> {
  const [clock] = await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.instanceKey, instanceKey), ne(clocks.status, 'superseded')))
  if (clock === undefined) return null
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  return rule.kind === 'clock' ? subjectDueOfClock(clock, rule) : null
}
