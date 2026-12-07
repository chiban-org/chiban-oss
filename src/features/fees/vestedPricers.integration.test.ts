import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { loadApplicationContext } from '@/features/applications/context'
import { previewFees } from '@/features/fees/preview'
import { setActivePackForTest } from '@/features/packs/registry'
import { feesWouldChange } from '@/features/permits/correction/feeCheck'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VESTING_PACK } from '@/test/packs/xx/vesting'
import { postAction } from '@/test/panelForm'
import { setupVestingWorld, VESTING_FEES } from '@/test/vestingWorld'

const signal = new AbortController().signal
let handle: TestDb
let v: Awaited<ReturnType<typeof setupVestingWorld>>

beforeEach(async () => {
  handle = await makeTestDb()
  v = await setupVestingWorld(handle.db, XX_VESTING_PACK)
})

afterEach(async () => {
  vi.useRealTimers()
  setActivePackForTest(null)
  await handle.drop()
})

const FLAT_5000 = { op: 'flat', cents: 5000 }
const FLAT_9000 = { op: 'flat', cents: 9000 }
const PER_SQ_FT = {
  op: 'per_unit',
  source: { kind: 'field', field: 'finished_sq_ft' },
  centsPerUnit: 35,
}

async function publishApprovalFee(expr: unknown, effectiveOn: string) {
  const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
  const body = {
    key: VESTING_FEES,
    lines: [{ code: 'base', label: 'Base fee', due: 'at_approval', expr }],
  }
  const published = await postAction(
    handle.db,
    v.world.admin,
    publishAction,
    { kind: 'fee_schedule', key: VESTING_FEES, body: JSON.stringify(body), effectiveOn },
    at(effectiveOn),
  )
  expect(published).toMatchObject({ ok: true })
}

async function laterPermitVestedAt(vested: unknown): Promise<string> {
  await publishApprovalFee(vested, '2027-02-01')
  const first = await v.fileFirstPermit('2027-03-01')
  await publishApprovalFee(FLAT_9000, '2027-04-01')
  return await v.fileLaterPermit('2027-05-03', { seriesOf: first })
}

async function contextOf(id: string) {
  const app = await loadApplicationContext(handle.db, id, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'missing application')
  return app
}

function onDay(day: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at(day))
}

describe('fee pricers outside the assessment', () => {
  it('previews the fee a vested later permit is then charged', async () => {
    const later = await laterPermitVestedAt(FLAT_5000)
    onDay('2027-05-10')
    const preview = await previewFees(handle.db, await contextOf(later), signal)
    vi.useRealTimers()
    expect(preview?.totalCents).toBe(5000)
    expect(await v.assessedTotal(later, 'at_approval', '2027-05-10')).toBe(5000)
  })

  it('sees a quantity correction change the fee of a vested per-unit schedule', async () => {
    const later = await laterPermitVestedAt(PER_SQ_FT)
    const app = await contextOf(later)
    onDay('2027-05-10')
    const changes = await feesWouldChange(
      handle.db,
      app,
      { ...app.values, finished_sq_ft: 100 },
      signal,
    )
    vi.useRealTimers()
    expect(changes).toBe(true)
  })
})
