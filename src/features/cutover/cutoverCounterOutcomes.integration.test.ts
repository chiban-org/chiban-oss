import { NH_PACK } from '@packs/nh'
import { NH_PERMIT_KEY } from '@packs/nh/lifecycles/permit'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { importCutoverCsv } from '@/features/cutover/importCutover'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { type CutoverTestRow, cutoverCsv, electricalRow } from '@/test/cutoverRows'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const NOW = new Date('2027-06-01T16:00:00Z')

function counterWithOutcomes(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.key !== NH_PERMIT_KEY) return lifecycle
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) =>
      t.key === 'issue_at_counter'
        ? {
            ...t,
            to: { approved: 'decided', issued: 'issued' },
            action: { type: 'staff_action', outcomes: ['approved', 'issued'] },
            citation: { label: 'Town rule', url: null },
          }
        : t,
    ),
  }
}

const COUNTER_OUTCOMES_PACK: StatePack = {
  ...NH_PACK,
  manifest: {
    ...NH_PACK.manifest,
    lifecycles: (NH_PACK.manifest.lifecycles ?? []).map(counterWithOutcomes),
  },
}

function counterOnly(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.key !== NH_PERMIT_KEY) return lifecycle
  return { ...lifecycle, transitions: lifecycle.transitions.filter((t) => t.key !== 'issue') }
}

const COUNTER_ONLY_PACK: StatePack = {
  ...NH_PACK,
  manifest: {
    ...NH_PACK.manifest,
    lifecycles: (NH_PACK.manifest.lifecycles ?? []).map(counterOnly),
  },
}

let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  setActivePackForTest(COUNTER_OUTCOMES_PACK)
  world = await setupPermitWorld(handle.db, { starters: ['nh.starter.electrical'] })
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function imported(row: CutoverTestRow) {
  const result = await importCutoverCsv(
    handle.db,
    world.staff,
    { bytes: cutoverCsv([row]), dryRun: false, now: NOW },
    signal,
  )
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
  const [line] = result.value.rows
  const [app] = await handle.db
    .select({
      state: applications.state,
      decidedOn: applications.decidedOn,
      issuedOn: applications.issuedOn,
    })
    .from(applications)
    .where(eq(applications.number, line?.applicationNumber ?? ''))
  return { errors: line?.errors, app }
}

describe('a cutover row on a lifecycle whose counter move either approves or issues', () => {
  it.each([
    ['either approves or issues', COUNTER_OUTCOMES_PACK],
    ['issues only, with no issue after a decision', COUNTER_ONLY_PACK],
  ])('declares a counter move that %s, which the pack schema accepts', (_story, pack) => {
    const parsed = PackManifestSchema.safeParse(pack.manifest)
    expect(parsed.success ? [] : parsed.error.issues).toEqual([])
  })

  it('carries an issued row that gives a decision date through the decision', async () => {
    const { errors, app } = await imported(electricalRow('O-1', { decided_on: '2027-02-08' }))
    expect(errors).toEqual([])
    expect(app).toEqual({ state: 'issued', decidedOn: '2027-02-08', issuedOn: '2027-02-10' })
  })

  it('issues a row with no decision date at the counter and leaves the decision date empty', async () => {
    const { errors, app } = await imported(electricalRow('O-2'))
    expect(errors).toEqual([])
    expect(app).toEqual({ state: 'issued', decidedOn: null, issuedOn: '2027-02-10' })
  })

  it('refuses an issued row whose decision date no path through a decision can keep', async () => {
    setActivePackForTest(COUNTER_ONLY_PACK)
    try {
      const { errors } = await imported(electricalRow('O-3', { decided_on: '2027-02-08' }))
      expect(errors).toEqual(['state_not_carried'])
    } finally {
      setActivePackForTest(COUNTER_OUTCOMES_PACK)
    }
  })
})
