import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, notificationOutbox } from '@/db/schema'
import { feeBalance } from '@/features/ledger/feeBalance'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const COUNTER_TYPE = 'XC'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    COUNTER_TYPE,
    appTypeBody({
      key: COUNTER_TYPE,
      prefix: COUNTER_TYPE,
      classification: 'xx.trade_permit',
      bindings: [],
      workflow: {
        allowsDirectIssue: true,
        substeps: [],
        closesOn: 'certificate_of_occupancy',
        switches: { 'xx.direct_issue': true },
      },
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submitted(): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', values: { finished_sq_ft: 400 } },
    at('2027-05-03'),
    COUNTER_TYPE,
  )
  return made.applicationId
}

async function approvalCharge(id: string) {
  const balance = await feeBalance(handle.db, id, signal)
  return balance.lines.filter((l) => l.stage === 'at_approval').reduce((s, l) => s + l.dueCents, 0)
}

async function feesDueNotices(id: string): Promise<number> {
  const rows = await handle.db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(and(eq(notificationOutbox.applicationId, id), eq(notificationOutbox.event, 'fees_due')))
  return rows.length
}

describe('a permit issued at the counter', () => {
  it('assesses the approval fee and sends the fees notice as a core direct issue does', async () => {
    const pinned = await submitted()
    const done = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id: pinned },
      'issue_at_counter',
      { acted_on: '2027-05-03' },
      at('2027-05-03'),
    )
    expect(done).toMatchObject({ ok: true })
    expect({ charge: await approvalCharge(pinned), notices: await feesDueNotices(pinned) }).toEqual(
      { charge: 14000, notices: 1 },
    )
  })
})
