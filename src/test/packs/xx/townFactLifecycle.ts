import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_APP_LIFECYCLES } from './appLifecycles'
import { XX_BOARD_LIFECYCLE } from './boardLifecycle'
import { XX_BOARD_KEY } from './permitLifecycle'
import { xxPackWith } from './variants'

export const XX_PROCEDURE_FACT = 'xx.procedure'
export const XX_BOARD_CITY_KEY = 'xx.board_city'

const COMPLETE = {
  key: 'complete',
  label: 'Find complete',
  from: 'submitted',
  to: 'under_review',
  action: { type: 'completeness' as const },
  actors: ['official'],
  purpose: 'complete' as const,
  emits: ['application_completed'],
}

export const XX_BOARD_CITY_LIFECYCLE: Lifecycle = {
  ...XX_BOARD_LIFECYCLE,
  key: XX_BOARD_CITY_KEY,
  transitions: XX_BOARD_LIFECYCLE.transitions.map((t) => (t.key === 'accept' ? COMPLETE : t)),
}

const BASE = XX_APP_LIFECYCLES.manifest

export const XX_TOWN_FACT_LIFECYCLES: StatePack = xxPackWith({
  manifest: {
    ...BASE,
    classifications: BASE.classifications.map((c) => {
      if (c.key !== 'xx.board_variance') return c
      const { lifecycleKey: _pinned, ...rest } = c
      return {
        ...rest,
        lifecycleBy: {
          townFact: XX_PROCEDURE_FACT,
          lifecycles: { county: XX_BOARD_KEY, city: XX_BOARD_CITY_KEY },
          default: XX_BOARD_KEY,
        },
      }
    }),
    lifecycles: [...(BASE.lifecycles ?? []), XX_BOARD_CITY_LIFECYCLE],
    localOptions: {
      ...BASE.localOptions,
      townFacts: [
        ...BASE.localOptions.townFacts,
        {
          key: XX_PROCEDURE_FACT,
          label: 'Procedure',
          choices: [
            { key: 'county', label: 'County procedure' },
            { key: 'city', label: 'City procedure' },
          ],
        },
      ],
    },
  },
  pack: { ruleAreas: XX_APP_LIFECYCLES.ruleAreas },
})
