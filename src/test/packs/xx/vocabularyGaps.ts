import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_CHILD_REVOKE } from './childRevoke'
import { mapTransition, xxLifecycleWith } from './lifecycleVariants'

function supersedingChallenge(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) => ({
      ...t,
      effects: t.effects?.map((e) =>
        e.type === 'reverse_parent'
          ? { type: 'supersede_parent', link: e.link, transition: e.transition }
          : e,
      ),
    })),
  }
}

export const XX_CHILD_SUPERSEDES_PARENT: StatePack = {
  ...XX_CHILD_REVOKE,
  manifest: {
    ...XX_CHILD_REVOKE.manifest,
    lifecycles: (XX_CHILD_REVOKE.manifest.lifecycles ?? []).map((l) =>
      l.key === 'xx.revoking_challenge' ? supersedingChallenge(l) : l,
    ),
  },
}

const SERVED = mapTransition('take_up', {
  action: { type: 'service', methods: ['hand', 'mail', 'posting'] },
})
const PAID = mapTransition('abandon', { action: { type: 'payment' } })

export const XX_SERVICE_AND_PAYMENT_STEPS: StatePack = xxLifecycleWith((l) => PAID(SERVED(l)))
