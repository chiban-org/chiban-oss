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
  ['issue', 'granted', 'issued'],
  ['suspend', 'issued', 'suspended'],
  ['resume', 'suspended', 'issued'],
  ['expire', 'granted', 'expired'],
  ['close', 'issued', 'closed'],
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
              {
                key: 'expired',
                label: 'Expired',
                category: 'closed_other' as const,
                terminal: true as const,
              },
            ],
            transitions: [
              ...lifecycle.transitions,
              ...MOVES.map(([key, from, to]) => ({
                key: `${key}_permit`,
                label: key,
                from,
                to,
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
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function listQueue(filters: WorkQueueFilters): Promise<string[]> {
  const page = await listWorkQueue(handle.db, world.staff, { filters, limit: 50 }, signal, NOW)
  return page.rows.map((r) => r.applicationId).sort()
}

describe('a runner case on a core-named state', () => {
  it('lists a pinned suspended case under suspended and not under issued', async () => {
    expect(await listQueue({ states: ['suspended'] })).toEqual([suspendedCase])
    expect(await listQueue({ states: ['issued'] })).toEqual([issuedCase])
  })

  it('lists a pinned expired case under expired and not under withdrawn', async () => {
    expect(await listQueue({ states: ['expired'] })).toEqual([expiredCase])
    expect(await listQueue({ states: ['withdrawn'] })).toEqual([])
  })
})
