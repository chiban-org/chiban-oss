import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { listWorkQueue, type WorkQueueFilters } from '@/features/queue/workQueue'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK, XX_HOOK_PACK, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'
import { xxPackWith } from '@/test/packs/xx/variants'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T17:00:00Z')

const MOVES = [
  ['issue', 'granted', 'issued', undefined],
  ['suspend', 'issued', 'suspended', 'suspend'],
  ['pause', 'suspended', 'on_hold', 'suspend'],
  ['resume', 'suspended', 'issued', 'resume'],
  ['recover', 'on_hold', 'issued', 'resume'],
  ['expire', 'granted', 'expired', 'expire'],
  ['lapse', 'issued', 'lapsed', 'expire'],
  ['close', 'issued', 'closed', undefined],
] as const

const CORE_KEYED_PACK = xxPackWith({
  manifest: {
    ...XX_HOOK_PACK.manifest,
    lifecycles: (XX_HOOK_PACK.manifest.lifecycles ?? []).map((lifecycle) =>
      lifecycle.key === XX_HOOK.key
        ? {
            ...lifecycle,
            states: [
              ...lifecycle.states,
              { key: 'issued', label: 'Issued', category: 'active' as const },
              { key: 'suspended', label: 'Suspended', category: 'active' as const },
              { key: 'on_hold', label: 'On hold', category: 'active' as const },
              {
                key: 'lapsed',
                label: 'Lapsed',
                category: 'closed_other' as const,
                terminal: true as const,
              },
              {
                key: 'expired',
                label: 'Expired',
                category: 'closed_other' as const,
                terminal: true as const,
              },
            ],
            transitions: [
              ...lifecycle.transitions,
              ...MOVES.map(([key, from, to, purpose]) => ({
                key: `${key}_permit`,
                label: key,
                from,
                to,
                ...(purpose === undefined ? {} : { purpose }),
                action: { type: 'staff_action' as const },
                actors: ['official'],
              })),
            ],
          }
        : lifecycle,
    ),
  },
})

let handle: TestDb
let world: LifecycleWorld
let issuedCase: string
let suspendedCase: string
let expiredCase: string
let onHoldCase: string
let lapsedCase: string

async function caseIn(state: string): Promise<string> {
  const made = await makeApplication(handle.db, world, { state }, NOW, XX_HOOK_TYPE_KEY)
  return made.applicationId
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, CORE_KEYED_PACK)
  issuedCase = await caseIn('issued')
  suspendedCase = await caseIn('suspended')
  expiredCase = await caseIn('expired')
  onHoldCase = await caseIn('on_hold')
  lapsedCase = await caseIn('lapsed')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function listQueue(filters: WorkQueueFilters): Promise<string[]> {
  const page = await listWorkQueue(handle.db, world.staff, { filters, limit: 50 }, signal, NOW)
  return page.rows.map((r) => r.applicationId).sort()
}

describe('a runner case on a state named for what entered it', () => {
  it('lists a case under suspended when a suspend move enters its state, whatever the key', async () => {
    expect((await listQueue({ states: ['suspended'] })).sort()).toEqual(
      [suspendedCase, onHoldCase].sort(),
    )
    expect(await listQueue({ states: ['issued'] })).toEqual([issuedCase])
  })

  it('lists a case under expired when an expire move enters its state, whatever the key', async () => {
    expect((await listQueue({ states: ['expired'] })).sort()).toEqual(
      [expiredCase, lapsedCase].sort(),
    )
    expect(await listQueue({ states: ['withdrawn'] })).toEqual([])
  })
})
