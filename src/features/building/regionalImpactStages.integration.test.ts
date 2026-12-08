import { NH_PACK } from '@packs/nh'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordRegionalImpactDetermination } from '@/features/building/regionalImpact'
import { setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const OWN_NAMES: ReadonlyMap<string, string> = new Map([
  ['under_review', 'in_review'],
  ['decided', 'approved_pending'],
  ['issued', 'in_force'],
])

const ownName = (key: string): string => OWN_NAMES.get(key) ?? key

function renamedTarget(to: LifecycleTransition['to']): LifecycleTransition['to'] {
  if (to === undefined || typeof to === 'string') return to === undefined ? to : ownName(to)
  return Object.fromEntries(
    Object.entries(to).map(([outcome, key]) => [outcome, key === null ? null : ownName(key)]),
  )
}

function withOwnNames(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    states: lifecycle.states.map((s) => ({ ...s, key: ownName(s.key) })),
    transitions: lifecycle.transitions.map((t) => ({
      ...t,
      from: typeof t.from === 'string' ? ownName(t.from) : t.from.map(ownName),
      to: renamedTarget(t.to),
    })),
  }
}

const OWN_NAMED_PACK: StatePack = {
  ...NH_PACK,
  manifest: {
    ...NH_PACK.manifest,
    lifecycles: (NH_PACK.manifest.lifecycles ?? []).map((l) =>
      l.caseKind === 'application' ? withOwnNames(l) : l,
    ),
    classifications: NH_PACK.manifest.classifications.map((c) => ({
      ...c,
      requiredSubsteps: c.requiredSubsteps.map((s) => ({ ...s, state: ownName(s.state) })),
    })),
  },
}

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(OWN_NAMED_PACK)
  world = await setupPermitWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function determineAt(state: string) {
  const made = await makeApplication(handle.db, world, { state })
  return await recordRegionalImpactDetermination(
    handle.db,
    world.staff,
    {
      applicationId: made.applicationId,
      determination: 'no',
      determinedOn: '2027-03-02' as CivilDate,
    },
    signal,
  )
}

describe('the regional impact determination on a lifecycle with its own state names', () => {
  it('is recorded while the permit is under review', async () =>
    expect(await determineAt('in_review')).toEqual({ ok: true, value: undefined }))

  it('is recorded once the permit is approved and not yet issued', async () =>
    expect(await determineAt('approved_pending')).toEqual({ ok: true, value: undefined }))

  it('is refused once the permit is in force', async () =>
    expect(await determineAt('in_force')).toEqual({ ok: false, error: 'after_issuance' }))
})
