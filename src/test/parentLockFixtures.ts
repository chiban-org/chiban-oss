import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { enforcementOrders } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { openCase as openEnforcementCase } from '@/features/enforcement/cases'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { caseTableOf } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle } from '@/features/packs/schema'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { PROBE_CLOCK, probeClockRule } from '@/test/lifecycleKindFixtures'
import { PARENT_CASE_FIXTURE } from '@/test/lifecycleKindPurposeFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { loggedRequest } from '@/test/rtkFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const PROBE_OF_ORDER = 'xx.probe_of_order'
const RULE = { label: 'Vellmora Enforcement Act 3', url: 'https://laws.example/vellmora/enf' }
const recordOrder = {
  type: 'move_parent' as const,
  link: 'xx.order_of',
  transition: 'record_order',
}

export const CHAIN_ORDER: Lifecycle = {
  key: 'xx.chain_order',
  version: 1,
  caseKind: 'enforcement_order',
  initial: 'ready',
  clockRules: [PROBE_CLOCK],
  states: [
    { key: 'ready', label: 'Ready to issue', category: 'intake' },
    { key: 'issued', label: 'Issued', category: 'active' },
    { key: 'complied', label: 'Complied with', category: 'closed_approved', terminal: true },
  ],
  transitions: [
    {
      key: 'issue_order',
      label: 'Issue the order',
      from: 'ready',
      to: 'issued',
      purpose: 'issue_order',
      action: { type: 'staff_action' },
      actors: ['official'],
      effects: [recordOrder],
    },
    {
      key: 'lapse',
      label: 'Issued by law',
      from: 'ready',
      to: 'issued',
      action: { type: 'staff_action' },
      actors: ['operation_of_law'],
      citation: RULE,
      operationOfLaw: { clock: PROBE_CLOCK, trigger: 'on_elapse', effectiveOn: 'fired_on' },
      effects: [recordOrder],
    },
    {
      key: 'comply',
      label: 'Complied with',
      from: 'issued',
      to: 'complied',
      purpose: 'comply',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
  ],
}

export const CHAIN_RECORDS: Lifecycle = {
  key: 'xx.chain_records',
  version: 1,
  caseKind: 'records_request',
  initial: 'a',
  states: [
    { key: 'a', label: 'A', category: 'open' },
    { key: 'b', label: 'B', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'push',
      label: 'Push the order',
      from: 'a',
      to: 'b',
      purpose: 'respond',
      action: { type: 'staff_action' },
      actors: ['official'],
      effects: [{ type: 'move_parent', link: PROBE_OF_ORDER, transition: 'issue_order' }],
    },
    {
      key: 'close_order',
      label: 'Close with the order',
      from: 'a',
      to: 'b',
      purpose: 'withdraw',
      action: { type: 'staff_action' },
      actors: ['official'],
      effects: [
        {
          type: 'close_related',
          link: PROBE_OF_ORDER,
          transition: 'issue_order',
          direction: 'outgoing',
        },
      ],
    },
  ],
}

function chainPack() {
  const m = XX_PACK.manifest
  return {
    ...XX_PACK,
    manifest: {
      ...m,
      rules: [...m.rules, probeClockRule(true)],
      lifecycles: [...(m.lifecycles ?? []), PARENT_CASE_FIXTURE, CHAIN_ORDER, CHAIN_RECORDS],
      linkKinds: [
        ...(m.linkKinds ?? []),
        {
          key: PROBE_OF_ORDER,
          label: 'Probe of',
          shape: 'child' as const,
          from: 'records_request' as const,
          to: 'enforcement_order' as const,
        },
      ],
    },
  }
}

async function pinAndOpen(
  db: Db,
  staff: Actor,
  ref: CaseRef,
  pin: { lifecycle: Lifecycle; on: string },
) {
  const { lifecycle, on } = pin
  await db.execute(
    sql`update ${caseTableOf(ref.kind)} set state = ${PRE_FILING_STATE}, state_category = 'intake', lifecycle_key = ${lifecycle.key}, lifecycle_version = 1, row_version = 1 where id = ${ref.id}`,
  )
  const opened = await db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: on as CivilDate, expectedRowVersion: 1 },
      signal,
      new Date(`${on}T16:00:00Z`),
    ),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'chain case not opened')
}

async function orderRow(db: Db, caseId: string, staff: Actor): Promise<string> {
  const [order] = await db
    .insert(enforcementOrders)
    .values({
      caseId,
      number: 'CD-2027-0903',
      ruleKey: 'probe.order',
      ruleVersion: 1,
      correctiveAction: 'Remove it',
      draftedBy: staff.userId,
      ...withStatus('enforcement_order', 'draft'),
    })
    .returning({ id: enforcementOrders.id })
  if (order === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'order not inserted')
  return order.id
}

export interface ParentChain {
  parentCase: CaseRef
  order: CaseRef
  request: CaseRef
  staff: Actor
}

export async function parentChain(db: Db, on: string): Promise<ParentChain> {
  setActivePackForTest(chainPack())
  const { staff } = await setupEnforcementWorld(db)
  const made = await openEnforcementCase(db, staff, { locationText: '3 Chain Rd' }, signal)
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'chain case not made')
  const parentCase: CaseRef = { kind: 'enforcement_case', id: made.value.caseId }
  const order: CaseRef = { kind: 'enforcement_order', id: await orderRow(db, parentCase.id, staff) }
  const request: CaseRef = { kind: 'records_request', id: await loggedRequest(db, staff) }
  await pinAndOpen(db, staff, parentCase, { lifecycle: PARENT_CASE_FIXTURE, on })
  await pinAndOpen(db, staff, order, { lifecycle: CHAIN_ORDER, on })
  await pinAndOpen(db, staff, request, { lifecycle: CHAIN_RECORDS, on })
  await db.transaction(async (tx) => {
    const createdOn = on as CivilDate
    await linkCases(tx, {
      linkKind: 'xx.order_of',
      from: order,
      to: parentCase,
      targetTransitionId: null,
      createdOn,
    })
    await linkCases(tx, {
      linkKind: PROBE_OF_ORDER,
      from: request,
      to: order,
      targetTransitionId: null,
      createdOn,
    })
  })
  return { parentCase, order, request, staff }
}
