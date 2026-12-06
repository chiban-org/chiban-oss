import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordSelectmenCertification } from '@/features/boards/certification'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, certificationCase, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishUnpricedApprovalFee } from '@/test/hookCaseSteps'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import type { CivilDate } from '@/types/civilDate'

const sweeps = vi.hoisted((): { results: unknown[] } => ({ results: [] }))

vi.mock('@/features/lifecycle/runner/sweep', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/features/lifecycle/runner/sweep')>()
  return {
    ...original,
    sweepCase: async (...args: Parameters<typeof original.sweepCase>) => {
      const result = await original.sweepCase(...args)
      sweeps.results.push(result)
      return result
    },
  }
})

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

let handle: TestDb
let world: ByLawWorld
let late: CaseRef

beforeEach(async () => {
  sweeps.results = []
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
  late = await certificationCase(handle.db, world, '2027-05-19')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const certify = () =>
  recordSelectmenCertification(
    handle.db,
    world.staff,
    { applicationId: late.id, requestedOn: d('2027-05-20'), outcome: 'certified' },
    signal,
    at('2027-05-21'),
  )

async function caseRowIsFree(): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${late.id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe('recording a certification on a pinned case', () => {
  it('waits for an office closure edit before it locks the case', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = certify()
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree()
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('lists a deemed approval whose fee could not be priced as deferred', async () => {
    await publishUnpricedApprovalFee(handle.db, world as never)
    late = await certificationCase(handle.db, world, '2027-05-19')
    expect(await certify()).toMatchObject({ ok: true })
    expect(sweeps.results).toEqual([
      expect.objectContaining({ feesDeferred: [`application:${late.id}`] }),
    ])
  })
})
