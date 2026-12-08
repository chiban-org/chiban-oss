import { and, eq, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { caseEvents, clocks, enforcementOrders } from '@/db/schema'
import { openCase as openEnforcementCase } from '@/features/enforcement/cases'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { caseTableOf } from '@/features/lifecycle/store/caseRow'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, Lifecycle, StatePack } from '@/features/packs/schema'
import { citationWorld, issuedCitation } from '@/test/citationFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { insertInspection, setupInspectionWorld } from '@/test/inspectionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { loggedRequest } from '@/test/rtkFixtures'

export const PROBE_CLOCK = 'xx.probe.clock'

const CITATION = { label: 'Vellmora Permit Act 9', url: 'https://laws.example/vellmora/permit-act' }
const signal = new AbortController().signal

export interface KindFixtureOptions {
  bound?: boolean
  byLaw?: boolean
}

export function probeClockRule(byLaw: boolean): ClockRule {
  return {
    kind: 'clock',
    key: PROBE_CLOCK,
    version: 1,
    label: 'Probe clock',
    citation: CITATION,
    clockType: 'action_due',
    whose: 'official',
    startEvent: 'received',
    length: { unit: 'days', value: 10 },
    direction: 'after',
    consequence: byLaw
      ? { kind: 'lifecycle_outcome', text: 'The case closes by law.' }
      : { kind: 'none_stated', text: 'The case shows as overdue.' },
    extension: { allowed: false, note: 'No extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  }
}

export function lifecycleKindFixture(kind: CaseKind, options: KindFixtureOptions = {}): Lifecycle {
  const lapse = {
    key: 'lapse',
    label: 'Lapse',
    from: 'a',
    to: 'b',
    action: { type: 'staff_action' as const },
    actors: ['operation_of_law'],
    citation: CITATION,
    operationOfLaw: {
      clock: PROBE_CLOCK,
      trigger: 'on_elapse' as const,
      effectiveOn: 'fired_on' as const,
    },
  }
  return {
    key: `xx.probe_${kind}`,
    version: 1,
    caseKind: kind,
    initial: 'a',
    states: [
      { key: 'a', label: 'A', category: 'open' },
      { key: 'b', label: 'B', category: 'closed_other', terminal: true },
    ],
    transitions: [
      {
        key: 'finish',
        label: 'Finish',
        from: 'a',
        to: 'b',
        action: { type: 'staff_action' },
        actors: ['official'],
      },
      ...(options.byLaw === true ? [lapse] : []),
    ],
    ...(options.bound === true || options.byLaw === true ? { clockRules: [PROBE_CLOCK] } : {}),
  }
}

export function withKindFixture(pack: StatePack, lifecycle: Lifecycle, byLaw = false): StatePack {
  const m = pack.manifest
  return {
    ...pack,
    manifest: {
      ...m,
      rules: [...m.rules, probeClockRule(byLaw)],
      lifecycles: [...(m.lifecycles ?? []), lifecycle],
    },
  }
}

async function legacyRow(db: Db, kind: CaseKind): Promise<string> {
  if (kind === 'enforcement_case' || kind === 'enforcement_order') {
    const world = await setupEnforcementWorld(db)
    const opened = await openEnforcementCase(
      db,
      world.staff,
      { locationText: '1 Probe Way' },
      signal,
    )
    if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'probe case not opened')
    if (kind === 'enforcement_case') return opened.value.caseId
    const [order] = await db
      .insert(enforcementOrders)
      .values({
        caseId: opened.value.caseId,
        number: 'CD-2027-0901',
        ruleKey: 'probe.order',
        ruleVersion: 1,
        correctiveAction: 'Remove it',
        draftedBy: world.staff.userId,
        ...withStatus('enforcement_order', 'draft'),
      })
      .returning({ id: enforcementOrders.id })
    return order?.id ?? ''
  }
  if (kind === 'citation') {
    setActivePackForTest(XX_CITATION)
    const { store } = await makeTestStore()
    return (await issuedCitation(db, store, await citationWorld(db))).citationId
  }
  if (kind === 'inspection') {
    const world = await setupInspectionWorld(db)
    return await insertInspection(db, world.trade.applicationId, 'rough')
  }
  if (kind === 'records_request') {
    return await loggedRequest(db, (await setupEnforcementWorld(db)).staff)
  }
  throw new AppError(ErrorIds.DB_INVARIANT, 'No probe row for this kind', { kind })
}

export async function insertFixtureCase(
  db: Db,
  lifecycle: Lifecycle,
  options: KindFixtureOptions = {},
): Promise<CaseRef> {
  const ref: CaseRef = { kind: lifecycle.caseKind, id: await legacyRow(db, lifecycle.caseKind) }
  setActivePackForTest(withKindFixture(activePack(), lifecycle, options.byLaw === true))
  await db.execute(
    sql`update ${caseTableOf(ref.kind)} set state = ${PRE_FILING_STATE}, state_category = 'intake', lifecycle_key = ${lifecycle.key}, lifecycle_version = ${lifecycle.version}, row_version = 1 where id = ${ref.id}`,
  )
  await db.delete(clocks).where(and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id)))
  await db
    .delete(caseEvents)
    .where(and(eq(caseEvents.caseKind, ref.kind), eq(caseEvents.caseId, ref.id)))
  return ref
}
