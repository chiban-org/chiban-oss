import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { type LinkKind, type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  CHILD_ORDER_FIXTURE,
  type OrderOfCase,
  orderOfCase,
  PARENT_CASE_FIXTURE,
  setCaseState,
} from '@/test/lifecycleKindPurposeFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (s: string) => new Date(`${s}T16:00:00Z`)
let handle: TestDb
let world: OrderOfCase

beforeEach(async () => {
  handle = await makeTestDb()
  world = await orderOfCase(handle.db, '2027-02-20')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function moveCaseInTransaction(
  ref: CaseRef,
  purpose: MovePurpose,
  on: string,
  options: { outcome?: string } = {},
) {
  return handle.db.transaction((tx) =>
    moveCase(
      tx,
      world.staff,
      { case: ref, purpose, effectiveOn: on as CivilDate, ...options },
      signal,
      at(on),
    ),
  )
}

const moveChild = moveCaseInTransaction

async function lastMoveOf(ref: CaseRef) {
  return (await caseTransitionsFor(handle.db, ref)).at(-1)
}

describe('move_parent', () => {
  it('moves the parent through the named transition on the same date', async () => {
    expect(await moveChild(world.order, 'issue_order', '2027-02-26')).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, world.parentCase)).toMatchObject({
      state: 'order_issued',
    })
    expect(await lastMoveOf(world.parentCase)).toMatchObject({
      transitionKey: 'record_order',
      effectiveOn: '2027-02-26',
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
    })
  })

  it('fails the child move when the parent cannot take the transition', async () => {
    await setCaseState(handle.db, world.parentCase, 'closed')
    expect(await moveChild(world.order, 'issue_order', '2027-02-26')).toMatchObject({
      ok: false,
      error: 'effect_failed',
    })
    expect(await loadCaseRow(handle.db, world.order)).toMatchObject({ state: 'ready' })
  })

  it('does nothing with ifAvailable when the parent cannot take it', async () => {
    await moveChild(world.order, 'issue_order', '2027-02-26')
    await setCaseState(handle.db, world.parentCase, 'in_court')
    expect(
      await moveChild(world.order, 'court_filing', '2027-03-10', { outcome: 'filed_with_clerk' }),
    ).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, world.parentCase)).toMatchObject({ state: 'in_court' })
    expect(await lastMoveOf(world.parentCase)).toMatchObject({ transitionKey: 'record_order' })
  })

  it('runs the ifAvailable parent move when the parent can take it', async () => {
    await moveChild(world.order, 'issue_order', '2027-02-26')
    await moveChild(world.order, 'court_filing', '2027-03-10', { outcome: 'filed_with_clerk' })
    expect(await loadCaseRow(handle.db, world.parentCase)).toMatchObject({ state: 'in_court' })
    expect(await lastMoveOf(world.parentCase)).toMatchObject({ transitionKey: 'court_by_order' })
  })

  it('dates the parent move no earlier than the parent range allows', async () => {
    await handle.db.execute(
      sql`update case_events set effective_on = '2027-03-01' where case_kind = ${world.parentCase.kind} and case_id = ${world.parentCase.id}`,
    )
    const moved = await handle.db.transaction((tx) =>
      moveCase(
        tx,
        world.staff,
        { case: world.order, purpose: 'issue_order', effectiveOn: '2027-02-26' as CivilDate },
        signal,
        at('2027-03-05'),
      ),
    )
    expect(moved).toMatchObject({ ok: true })
    expect(await lastMoveOf(world.order)).toMatchObject({ effectiveOn: '2027-02-26' })
    expect(await lastMoveOf(world.parentCase)).toMatchObject({
      transitionKey: 'record_order',
      effectiveOn: '2027-03-01',
    })
  })

  it('locks the parent before the child', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      world.parentCase,
      () => moveCaseInTransaction(world.order, 'issue_order', '2027-02-26'),
      (t) => skipLockedRows(t, world.order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
  })

  it('locks the case an emit_on_parent move reaches before the child', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      world.parentCase,
      () => moveCaseInTransaction(world.order, 'send_notice', '2027-02-26'),
      (t) => skipLockedRows(t, world.order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
  })
})

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withLinkKind(kind: LinkKind, effect: Record<string, unknown>): PackManifest {
  const m = XX_PACK.manifest
  const reopen = {
    key: 'reopen',
    label: 'Reopen',
    from: 'closed',
    to: 'violation_found',
    action: { type: 'staff_action' as const },
    actors: ['official'],
    reopens: true as const,
    citation: { label: 'Vellmora Code Board Act 5', url: 'https://laws.example/vellmora/cb' },
  }
  const respond = {
    key: 'respond',
    label: 'Respond',
    from: 'issued',
    action: { type: 'staff_action' as const },
    actors: ['official'],
    effects: [effect],
  }
  return {
    ...m,
    linkKinds: [...(m.linkKinds ?? []).filter((k) => k.key !== kind.key), kind],
    lifecycles: [
      ...(m.lifecycles ?? []),
      { ...PARENT_CASE_FIXTURE, transitions: [...PARENT_CASE_FIXTURE.transitions, reopen] },
      { ...CHILD_ORDER_FIXTURE, transitions: [...CHILD_ORDER_FIXTURE.transitions, respond] },
    ],
  } as PackManifest
}

describe('move_parent validation', () => {
  const orderOf: LinkKind = {
    key: 'xx.order_of',
    label: 'Order of',
    shape: 'child',
    from: 'enforcement_order',
    to: 'enforcement_case',
  }
  const reopening = { type: 'move_parent', link: 'xx.order_of', transition: 'reopen' }

  it('reopens a terminal parent only through a link kind that may reopen', () =>
    expect(issuesOf(withLinkKind(orderOf, reopening))).toContain(
      'lifecycle xx.order_fixture@1: transition respond: move_parent reopens enforcement_case through xx.order_of, which may not reopen',
    ))

  it('accepts the reopening move through a link kind that may reopen', () =>
    expect(
      issuesOf(withLinkKind({ ...orderOf, mayReopen: true }, reopening)).filter((i) =>
        i.includes('fixture'),
      ),
    ).toEqual([]))
})
