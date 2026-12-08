import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { escrowAccounts, escrowEntries } from '@/db/schema'
import { postVoucher } from '@/features/money/escrow'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type EnforcementWorld,
  issuedOrder,
  setupEnforcementWorld,
  uploadProof,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_ESCROW,
  XX_ESCROW_LOW,
  XX_REVIEW_ESCROW,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  const pack = activePack()
  setActivePackForTest({
    ...pack,
    manifest: {
      ...pack.manifest,
      escrowKinds: XX_ESCROW.manifest.escrowKinds,
      payableKinds: XX_ESCROW.manifest.payableKinds,
      holdKinds: [
        ...(pack.manifest.holdKinds ?? []),
        { key: XX_ESCROW_LOW, label: 'Escrow below its floor' },
      ],
    },
  })
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an escrow account on an enforcement order', () => {
  it('draws a voucher against an invoice uploaded to the order', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const [account] = await handle.db
      .insert(escrowAccounts)
      .values({
        caseKind: 'enforcement_order',
        caseId: order.orderId,
        escrowKind: XX_REVIEW_ESCROW,
        initialCents: 100000,
        openedOn: '2027-06-01',
      })
      .returning()
    await handle.db
      .insert(escrowEntries)
      .values({ accountId: account?.id ?? '', kind: 'deposit', cents: 100000, on: '2027-06-01' })
    const invoice = await uploadProof(handle.db, store, world.staff, order.caseId, 'Invoice')
    const drawn = await handle.db.transaction((tx) =>
      postVoucher(
        tx,
        {
          accountId: account?.id ?? '',
          on: '2027-06-10' as CivilDate,
          cents: 10000,
          professional: 'Rowan Engineering',
          documentId: invoice,
        },
        world.finance,
        signal,
      ),
    )
    expect(drawn).toEqual({ ok: true, value: undefined })
  })
})
