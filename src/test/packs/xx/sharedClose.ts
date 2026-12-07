import { expect } from 'vitest'
import type { Db } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { openHookCase } from '@/test/hookWorld'
import { type LifecycleWorld, moveBy } from '@/test/lifecycleFixtures'
import { XX_HOOK, XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import { xxPackWith } from '@/test/packs/xx/variants'

const ENGINE = { kind: 'reserved', actor: 'operation_of_law' } as const

export const SHARED_CLOSE_ENDINGS = ['withdraw', 'expire_open', 'retire'] as const

export const SHARED_CLOSE_PACK = xxPackWith({
  manifest: {
    ...XX_HOOK_PACK.manifest,
    lifecycles: (XX_HOOK_PACK.manifest.lifecycles ?? []).map((lifecycle) =>
      lifecycle.key === XX_HOOK.key
        ? {
            ...lifecycle,
            transitions: [
              ...lifecycle.transitions,
              {
                key: 'expire_open',
                label: 'Expire',
                from: 'open',
                to: 'withdrawn',
                action: { type: 'staff_action' as const },
                actors: ['official', 'operation_of_law'],
                purpose: 'expire' as const,
              },
              {
                key: 'retire',
                label: 'Retire the file',
                from: 'open',
                to: 'withdrawn',
                action: { type: 'staff_action' as const },
                actors: ['official'],
              },
            ],
          }
        : lifecycle,
    ),
  },
})

export async function endedBy(
  db: Db,
  world: LifecycleWorld,
  transitionKey: string,
): Promise<CaseRef> {
  const ref = await openHookCase(db, world, '2027-03-01')
  const engine = transitionKey === 'expire_open'
  const by = engine ? { recordedBy: SYSTEM_ACTOR, decidedBy: ENGINE } : { recordedBy: world.staff }
  const moved = await moveBy(db, world, by, {
    ref,
    transitionKey,
    payload: {},
    effectiveOn: '2027-03-05',
  })
  expect({ transitionKey, moved }).toMatchObject({ transitionKey, moved: { ok: true } })
  return ref
}
