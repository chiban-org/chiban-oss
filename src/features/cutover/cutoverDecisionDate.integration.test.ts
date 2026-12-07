import { NH_PACK } from '@packs/nh'
import { NH_PERMIT_KEY } from '@packs/nh/lifecycles/permit'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { importCutoverCsv } from '@/features/cutover/importCutover'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { buildingRow, type CutoverTestRow, cutoverCsv, electricalRow } from '@/test/cutoverRows'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const NOW = new Date('2027-06-01T16:00:00Z')

function withReconsideration(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.key !== NH_PERMIT_KEY) return lifecycle
  return {
    ...lifecycle,
    transitions: [
      ...lifecycle.transitions,
      {
        key: 'reconsider',
        label: 'Reconsider',
        from: 'withdrawn',
        to: 'under_review',
        action: { type: 'staff_action' },
        actors: ['official'],
        purpose: 'open_hearing',
        reopens: true,
        citation: {
          label: 'Reconsideration ordinance',
          url: 'https://town.example/reconsideration',
        },
      },
    ],
  }
}

const RECONSIDERING_PACK: StatePack = {
  ...NH_PACK,
  manifest: {
    ...NH_PACK.manifest,
    lifecycles: (NH_PACK.manifest.lifecycles ?? []).map(withReconsideration),
  },
}

let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    starters: ['nh.starter.electrical', 'nh.starter.building'],
  })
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
    .select({ state: applications.state, decidedOn: applications.decidedOn })
    .from(applications)
    .where(eq(applications.number, line?.applicationNumber ?? ''))
  return { errors: line?.errors, app }
}

describe('a cutover row whose decision date the carried record would drop', () => {
  it('refuses a submitted building row that gives a decision date', async () => {
    const { errors, app } = await imported(
      buildingRow('E-1', { state: 'submitted', completed_date: '', decided_on: '2027-03-10' }),
    )
    expect(errors).toEqual(['state_not_carried'])
    expect(app).toBeUndefined()
  })

  it('refuses an under review row that gives a decision date', async () => {
    const { errors } = await imported(buildingRow('E-2', { decided_on: '2027-03-10' }))
    expect(errors).toEqual(['state_not_carried'])
  })

  it('refuses a row whose walk through the decision is reopened and clears the date', async () => {
    setActivePackForTest(RECONSIDERING_PACK)
    try {
      const { errors } = await imported(
        electricalRow('E-3', {
          state: 'under_review',
          issued_on: '',
          completed_date: '2027-02-08',
          decided_on: '2027-02-08',
        }),
      )
      expect(errors).toEqual(['state_not_carried'])
    } finally {
      setActivePackForTest(null)
    }
  })

  it('refuses an issued row whose issue date comes before its receipt', async () => {
    const { errors } = await imported(electricalRow('E-4', { issued_on: '2027-01-20' }))
    expect(errors).toEqual(['state_not_carried'])
  })
})
