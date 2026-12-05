import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ledgerEntries } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { postEntry } from '@/features/ledger/postEntry'
import { receiptPdfResponse } from '@/features/ledger/receiptAccess'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { addParty } from '@/features/projects/parties'
import { createProject } from '@/features/projects/projects'
import type { PermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  lineAllocation,
  setupTradeWorld,
  submittedTrade,
  type TradeFixture,
} from '@/test/ledgerFixtures'
import { staffActor } from '@/test/parcels'
import { staffWith } from '@/test/staffUsers'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = (await setupTradeWorld(handle.db)).world
})
afterEach(async () => {
  await handle.drop()
})

async function payFor(trade: TradeFixture, payerUserId?: string) {
  const posted = await handle.db.transaction((tx) =>
    postEntry(
      tx,
      {
        entryType: 'payment',
        method: 'cash',
        amountCents: 4500,
        postedAt: new Date('2027-03-02T15:00:00Z'),
        payerName: 'Payer',
        payerUserId,
        actor: { kind: 'user', userId: world.staff.userId },
        allocations: [lineAllocation(trade, 4500)],
      },
      signal,
    ),
  )
  if (!posted.ok) throw new Error(posted.error)
}

async function otherProject() {
  const stranger = await staffActor(handle.db, 'applicant')
  const project = await createProject(
    handle.db,
    stranger,
    { parcelId: world.parcelId, title: 'Other job' },
    signal,
  )
  if (!project.ok) throw new Error('project')
  return { stranger, projectId: project.value.projectId }
}

async function historyAmounts(actor: Actor | null, applicationId: string) {
  if (actor === null) return null
  const view = await getPortalApplicationView(handle.db, actor, applicationId, signal)
  return view.ok ? view.value.history.map((h) => h.amountCents) : null
}

describe('ledgerEntryVisibleTo', () => {
  it('applicant sees only the payments on their own applications, not the other 28', async () => {
    const mine = [await submittedTrade(handle.db, world), await submittedTrade(handle.db, world)]
    for (const trade of mine) await payFor(trade)
    const other = await otherProject()
    const theirs: TradeFixture[] = []
    for (let i = 0; i < 28; i += 1) {
      const trade = await submittedTrade(handle.db, world, undefined, other.projectId)
      await payFor(trade)
      theirs.push(trade)
    }
    for (const trade of mine) {
      expect(await historyAmounts(world.applicant, trade.applicationId)).toEqual([4500])
    }
    const first = theirs[0] as TradeFixture
    expect(await historyAmounts(world.applicant, first.applicationId)).toBeNull()
    const finance = await staffActor(handle.db, 'finance')
    expect(await historyAmounts(finance, first.applicationId)).toEqual([4500])
  })

  it('contractor party who did not pay sees no entries', async () => {
    const trade = await submittedTrade(handle.db, world)
    await payFor(trade)
    const contractor = await staffActor(handle.db, 'contractor')
    const added = await addParty(
      handle.db,
      world.staff,
      { projectId: world.projectId, role: 'contractor', name: 'Pat', userId: contractor.userId },
      signal,
    )
    expect(added.ok).toBe(true)
    expect(await historyAmounts(contractor, trade.applicationId)).toEqual([])
  })

  it('a contractor sees the entry they paid', async () => {
    const trade = await submittedTrade(handle.db, world)
    const contractor = await staffActor(handle.db, 'contractor')
    const added = await addParty(
      handle.db,
      world.staff,
      { projectId: world.projectId, role: 'contractor', name: 'Pat', userId: contractor.userId },
      signal,
    )
    expect(added.ok).toBe(true)
    await payFor(trade, contractor.userId)
    expect(await historyAmounts(contractor, trade.applicationId)).toEqual([4500])
  })

  it('reviewer cannot open the application, so sees no entries', async () => {
    const trade = await submittedTrade(handle.db, world)
    await payFor(trade)
    expect(await historyAmounts(world.reviewer, trade.applicationId)).toBeNull()
  })

  it("another applicant's entry is invisible", async () => {
    const trade = await submittedTrade(handle.db, world)
    await payFor(trade)
    const other = await otherProject()
    expect(await historyAmounts(other.stranger, trade.applicationId)).toBeNull()
  })

  it('a null actor sees nothing', async () => {
    await payFor(await submittedTrade(handle.db, world))
    expect(await historyAmounts(null, world.projectId)).toBeNull()
  })
})

async function collect(collector: Actor, trade: TradeFixture): Promise<string> {
  const paid = await recordCounterPayment(
    handle.db,
    collector,
    {
      method: 'cash',
      amountCents: 4500,
      payerName: 'Wren Holloway',
      allocations: [lineAllocation(trade, 4500)],
    },
    signal,
    new Date('2027-03-02T15:00:00Z'),
  )
  if (!paid.ok) throw new Error(paid.error)
  const [entry] = await handle.db
    .select({ receiptId: ledgerEntries.receiptId })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.id, paid.value.entryId))
  return entry?.receiptId ?? ''
}

describe('receipts for the person who collected the payment', () => {
  it('a plumbing inspector opens the receipt they collected but not one another user collected', async () => {
    const plumber = await staffWith(handle.db, ['plumbing_inspector'])
    const theirs = await collect(plumber, await submittedTrade(handle.db, world))
    const someoneElses = await collect(world.staff, await submittedTrade(handle.db, world))
    expect((await receiptPdfResponse(handle.db, plumber, theirs, signal)).status).toBe(200)
    expect((await receiptPdfResponse(handle.db, plumber, someoneElses, signal)).status).toBe(403)
  })
})
