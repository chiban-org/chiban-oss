import { afterEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { XX_HOOK_KEY, XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'

let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const HOOK_WITHOUT_WITHDRAW_PURPOSE: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...XX_HOOK_PACK.manifest,
    lifecycles: (XX_HOOK_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key === XX_HOOK_KEY
        ? {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'withdraw' ? { ...t, purpose: undefined } : t,
            ),
          }
        : l,
    ),
  },
}

async function withdrawnKinds(pack: StatePack): Promise<string[]> {
  handle = await makeTestDb()
  const world = await setupHookWorld(handle.db, pack)
  const app = await openHookCase(handle.db, world, '2027-04-01')
  const steps = hookSteps(handle.db, world)
  await steps.moveOn(app, 'withdraw', '2027-04-14')
  return await steps.recordEventKinds(app)
}

describe('the withdrawal series on an ending move', () => {
  it('applies to a move whose purpose is withdraw', async () =>
    expect(await withdrawnKinds(XX_HOOK_PACK)).toContain('application_withdrawn'))

  it('does not apply to an ending move with no purpose, whoever records it', async () =>
    expect(await withdrawnKinds(HOOK_WITHOUT_WITHDRAW_PURPOSE)).not.toContain(
      'application_withdrawn',
    ))
})
