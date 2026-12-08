import type { FactCondition, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '../lifecycle'
import { mapTransition, xxLifecycleWith } from '../lifecycleVariants'

export const XX_CHARTER = 'xx.charter'

const BASE = XX_LIFECYCLE.manifest

export function charteredWhen(when: FactCondition): StatePack {
  return xxLifecycleWith(mapTransition('take_up', { when }), {
    localOptions: {
      ...BASE.localOptions,
      townFacts: [
        ...BASE.localOptions.townFacts,
        {
          key: XX_CHARTER,
          label: 'Charter',
          choices: [
            { key: 'home_rule', label: 'Home rule' },
            { key: 'general_law', label: 'General law' },
          ],
        },
      ],
    },
  })
}

export const XX_HOME_RULE_TAKE_UP = charteredWhen({
  fact: 'townFact',
  key: XX_CHARTER,
  in: ['home_rule'],
})
