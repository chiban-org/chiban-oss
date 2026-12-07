import { readdirSync, readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseDisclosures, enforcementOrders, rtkRequests } from '@/db/schema'
import { legacyCategoryOf } from '@/features/lifecycle/kinds/legacyCategories'
import { setActivePackForTest } from '@/features/packs/registry'
import { closeRequest } from '@/features/rtk/requests'
import { citationWorld, requestedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { issuedOrder, judgmentFor, setupEnforcementWorld } from '@/test/enforcementFixtures'
import {
  newIssuedPermit,
  scheduledInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { loggedRequest, RTK_TODAY } from '@/test/rtkFixtures'

const signal = new AbortController().signal
const MIGRATIONS = new URL('../../../drizzle/', import.meta.url)
const STORAGE_FILE = readdirSync(MIGRATIONS).find((f) => f.endsWith('_phase_five_storage.sql'))
const CASE_TABLES = [
  ['enforcement_cases', 'enforcement_case'],
  ['enforcement_orders', 'enforcement_order'],
  ['citations', 'citation'],
  ['inspections', 'inspection'],
  ['rtk_requests', 'records_request'],
] as const
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function runBackfill(): Promise<void> {
  expect(STORAGE_FILE).toBeDefined()
  const statements = readFileSync(new URL(STORAGE_FILE ?? '', MIGRATIONS), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
  const first = statements.findIndex((s) => s.includes('SET "state" = "status"'))
  expect(first).toBeGreaterThan(-1)
  for (const statement of statements.slice(first)) await handle.db.execute(sql.raw(statement))
}

async function forgetState(table: string, id: string, status: string): Promise<void> {
  await handle.db.execute(
    sql.raw(
      `ALTER TABLE ${table} ALTER COLUMN state DROP NOT NULL, ALTER COLUMN state_category DROP NOT NULL`,
    ),
  )
  await handle.db.execute(
    sql.raw(
      `UPDATE ${table} SET status = '${status}', state = NULL, state_category = NULL WHERE id = '${id}'`,
    ),
  )
}

async function stateMismatches(): Promise<string[]> {
  const found: string[] = []
  for (const [table, kind] of CASE_TABLES) {
    const rows = await handle.db.execute<{
      id: string
      status: string
      state: string
      cat: string
    }>(sql.raw(`SELECT id, status, state, state_category AS cat FROM ${table}`))
    for (const r of rows.rows) {
      if (r.state !== r.status || r.cat !== legacyCategoryOf(kind, r.status)) {
        found.push(`${table} ${r.status}: ${r.state} ${r.cat}`)
      }
    }
  }
  return found
}

async function nullable(table: string, column: string): Promise<string | undefined> {
  const rows = await handle.db.execute<{ is_nullable: string }>(
    sql.raw(
      `SELECT is_nullable FROM information_schema.columns WHERE table_name = '${table}' AND column_name = '${column}'`,
    ),
  )
  return rows.rows[0]?.is_nullable
}

describe('phase 5 storage', () => {
  it('backfills state and category from status', async () => {
    const world = await setupEnforcementWorld(handle.db)
    const id = await loggedRequest(handle.db, world.staff)
    await forgetState('rtk_requests', id, 'awaiting_decision')
    await runBackfill()
    const [row] = await handle.db.select().from(rtkRequests).where(eq(rtkRequests.id, id))
    expect(row).toMatchObject({ state: 'awaiting_decision', stateCategory: 'open' })
  })

  it('reads a draft order as pre-filing intake', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, await setupEnforcementWorld(handle.db))
    await forgetState('enforcement_orders', order.orderId, 'draft')
    await runBackfill()
    const [row] = await handle.db
      .select()
      .from(enforcementOrders)
      .where(eq(enforcementOrders.id, order.orderId))
    expect(row).toMatchObject({ state: 'draft', stateCategory: 'intake' })
  })

  it('keeps one live disclosure per case and source', async () => {
    const ref = { caseKind: 'enforcement_case' as const, caseId: crypto.randomUUID() }
    const live = { ...ref, source: 'override' as const, decidedOn: '2027-02-01' }
    await handle.db
      .insert(caseDisclosures)
      .values({ ...live, disclosed: true, ground: 'Board vote' })
    await expectDbError(
      handle.db.insert(caseDisclosures).values({ ...live, disclosed: false, ground: 'Error' }),
      /case_disclosures_live_idx/,
    )
  })

  it('lets an appeal have no application', async () =>
    expect(await nullable('appeals', 'application_id')).toBe('YES'))

  it('references the move on each detail row', async () => {
    for (const table of [
      'order_service_events',
      'order_court_steps',
      'cure_notices',
      'citation_hearings',
      'citation_final_orders',
      'rtk_time_statements',
    ]) {
      expect(await nullable(table, 'case_transition_id')).toBe('YES')
    }
    expect(await nullable('enforcement_appeals', 'appeal_id')).toBe('YES')
  })

  it('writes state beside status on every legacy writer', async () => {
    const { store } = await makeTestStore()
    const world = await setupEnforcementWorld(handle.db)
    const order = await issuedOrder(handle.db, store, world)
    await judgmentFor(handle.db, store, world, order)
    const request = await loggedRequest(handle.db, world.staff)
    const closed = await closeRequest(
      handle.db,
      world.staff,
      { requestId: request, to: 'closed', expectedRowVersion: 1 },
      signal,
      RTK_TODAY,
    )
    expect(closed.ok).toBe(true)
    const inspections = await setupInspectionWorld(handle.db)
    const permit = await newIssuedPermit(handle.db, inspections, 'EL')
    await scheduledInspection(handle.db, inspections.inspector, permit.applicationId, 'rough')
    setActivePackForTest(XX_CITATION)
    await requestedCitation(handle.db, store, await citationWorld(handle.db))
    expect(await stateMismatches()).toEqual([])
  })
})
