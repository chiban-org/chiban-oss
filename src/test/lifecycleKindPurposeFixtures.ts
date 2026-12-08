import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { enforcementOrders } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { CASE_KIND_HOOKS, type CaseKindHook } from '@/features/lifecycle/kinds/registry'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { caseTableOf } from '@/features/lifecycle/store/caseRow'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle } from '@/features/packs/schema'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (on: string) => new Date(`${on}T16:00:00Z`)

export function purposeKindFixture(kind: CaseKind): Lifecycle {
  return {
    key: `xx.purpose_${kind}`,
    version: 1,
    caseKind: kind,
    initial: 'a',
    states: [
      { key: 'a', label: 'A', category: 'open' },
      { key: 'b', label: 'B', category: 'closed_other', terminal: true },
    ],
    transitions: [
      {
        key: 'resolve',
        label: 'Resolve',
        from: 'a',
        to: 'b',
        action: { type: 'staff_action', outcomes: ['acknowledged', 'other'] },
        actors: ['official'],
        purpose: 'resolve',
      },
      {
        key: 'record_order',
        label: 'Record the order',
        from: 'a',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'record_order',
      },
    ],
  }
}

async function opened(db: Db, actor: AnyActor, ref: CaseRef, on: string): Promise<CaseRef> {
  const result = await db.transaction((tx) =>
    openCase(
      tx,
      actor,
      { case: ref, onDate: on as CivilDate, expectedRowVersion: 1 },
      signal,
      at(on),
    ),
  )
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `fixture case not opened`)
  return ref
}

export async function openedPurposeCase(db: Db, kind: CaseKind, on: string): Promise<CaseRef> {
  const ref = await insertFixtureCase(db, purposeKindFixture(kind))
  return await opened(db, await staffActor(db, 'admin'), ref, on)
}

export async function withKindHook<T>(
  kind: CaseKind,
  patch: Partial<CaseKindHook>,
  run: () => Promise<T>,
): Promise<T> {
  const before = { ...CASE_KIND_HOOKS }
  const hook = Object.entries(before).find(([k]) => k === kind)?.[1]
  if (hook === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no hook for this kind')
  Object.assign(CASE_KIND_HOOKS, { [kind]: { ...hook, ...patch } })
  try {
    return await run()
  } finally {
    Object.assign(CASE_KIND_HOOKS, before)
  }
}

const OFFICIAL_STEP = { action: { type: 'staff_action' as const }, actors: ['official'] }
const BY_ENGINE = { action: { type: 'staff_action' as const }, actors: ['operation_of_law'] }

export const PARENT_CASE_FIXTURE: Lifecycle = {
  key: 'xx.case_fixture',
  version: 1,
  caseKind: 'enforcement_case',
  initial: 'violation_found',
  states: [
    { key: 'violation_found', label: 'Violation found', category: 'open' },
    { key: 'order_issued', label: 'Order issued', category: 'active' },
    { key: 'in_court', label: 'In court', category: 'active' },
    { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'record_order',
      label: 'Record the order',
      from: ['violation_found', 'order_issued'],
      to: 'order_issued',
      purpose: 'record_order',
      ...BY_ENGINE,
    },
    {
      key: 'court_by_order',
      label: 'In court by order',
      from: 'order_issued',
      to: 'in_court',
      purpose: 'court_by_order',
      ...BY_ENGINE,
    },
    {
      key: 'close',
      label: 'Close',
      from: ['violation_found', 'order_issued', 'in_court'],
      to: 'closed',
      purpose: 'close',
      ...OFFICIAL_STEP,
    },
  ],
}

export const CHILD_ORDER_FIXTURE: Lifecycle = {
  key: 'xx.order_fixture',
  version: 1,
  caseKind: 'enforcement_order',
  initial: 'ready',
  states: [
    { key: 'ready', label: 'Ready to issue', category: 'intake' },
    { key: 'issued', label: 'Issued', category: 'active' },
    { key: 'filed_with_court', label: 'Filed with the court clerk', category: 'active' },
    { key: 'complied', label: 'Complied with', category: 'closed_approved', terminal: true },
  ],
  transitions: [
    {
      key: 'issue_order',
      label: 'Issue the order',
      from: 'ready',
      to: 'issued',
      purpose: 'issue_order',
      ...OFFICIAL_STEP,
      effects: [{ type: 'move_parent', link: 'xx.order_of', transition: 'record_order' }],
    },
    {
      key: 'court_filing',
      label: 'File with the court',
      from: 'issued',
      to: { filed_with_clerk: 'filed_with_court' },
      purpose: 'court_filing',
      action: { type: 'staff_action', outcomes: ['filed_with_clerk'] },
      actors: ['official'],
      effects: [
        {
          type: 'move_parent',
          link: 'xx.order_of',
          transition: 'court_by_order',
          ifAvailable: true,
        },
      ],
    },
    {
      key: 'notify_case',
      label: 'Notify the case',
      from: 'ready',
      purpose: 'send_notice',
      ...OFFICIAL_STEP,
      effects: [{ type: 'emit_on_parent', event: 'cure_notice_sent', link: 'xx.order_of' }],
    },
    {
      key: 'comply',
      label: 'Complied with',
      from: ['issued', 'filed_with_court'],
      to: 'complied',
      purpose: 'comply',
      ...OFFICIAL_STEP,
    },
  ],
}

export interface OrderOfCase {
  parentCase: CaseRef
  order: CaseRef
  staff: AnyActor
}

async function draftOrderRow(db: Db, caseId: string, draftedBy: string): Promise<string> {
  const [order] = await db
    .insert(enforcementOrders)
    .values({
      caseId,
      number: 'CD-2027-0902',
      ruleKey: 'probe.order',
      ruleVersion: 1,
      correctiveAction: 'Remove it',
      draftedBy,
      ...withStatus('enforcement_order', 'draft'),
    })
    .returning({ id: enforcementOrders.id })
  if (order === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'order not inserted')
  return order.id
}

export async function orderOfCase(db: Db, on: string): Promise<OrderOfCase> {
  setActivePackForTest(XX_PACK)
  const staff = await staffActor(db, 'staff')
  const parentCase = await opened(db, staff, await insertFixtureCase(db, PARENT_CASE_FIXTURE), on)
  const pack = activePack()
  setActivePackForTest({
    ...pack,
    manifest: {
      ...pack.manifest,
      lifecycles: [...(pack.manifest.lifecycles ?? []), CHILD_ORDER_FIXTURE],
    },
  })
  const order: CaseRef = {
    kind: 'enforcement_order',
    id: await draftOrderRow(db, parentCase.id, staff.userId),
  }
  await db.execute(
    sql`update ${caseTableOf(order.kind)} set state = 'draft', state_category = 'intake', lifecycle_key = ${CHILD_ORDER_FIXTURE.key}, lifecycle_version = 1, row_version = 1 where id = ${order.id}`,
  )
  await opened(db, staff, order, on)
  await db.transaction((tx) =>
    linkCases(tx, {
      linkKind: 'xx.order_of',
      from: order,
      to: parentCase,
      targetTransitionId: null,
      createdOn: on as CivilDate,
    }),
  )
  return { parentCase, order, staff }
}

export async function setCaseState(db: Db, ref: CaseRef, state: string): Promise<void> {
  const category = PARENT_CASE_FIXTURE.states.find((s) => s.key === state)?.category ?? 'open'
  await db.execute(
    sql`update ${caseTableOf(ref.kind)} set state = ${state}, state_category = ${category} where id = ${ref.id}`,
  )
}
