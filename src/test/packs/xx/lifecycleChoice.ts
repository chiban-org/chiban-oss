import type { PackManifest, ProceedingClassification } from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS, XX_SITE_REVIEW } from './lifecycle'

export const XX_PROCEDURE_FACT_KEY = 'xx.procedure'
export const XX_CITY_PROCESS_KEY = 'xx.review_process_city'

export const XX_BY_PROCEDURE = {
  townFact: XX_PROCEDURE_FACT_KEY,
  lifecycles: { county: XX_REVIEW_PROCESS.key, city: XX_CITY_PROCESS_KEY },
  default: XX_REVIEW_PROCESS.key,
}

const { lifecycleKey: _pinned, ...UNPINNED } = XX_SITE_REVIEW

export function xxChoiceClassification(
  patch: Partial<ProceedingClassification>,
): ProceedingClassification {
  return { ...UNPINNED, lifecycleBy: XX_BY_PROCEDURE, ...patch }
}

export function xxChoiceManifest(patch: Partial<ProceedingClassification> = {}): PackManifest {
  const base = XX_LIFECYCLE.manifest
  return {
    ...base,
    classifications: base.classifications.map((c) =>
      c.key === XX_SITE_REVIEW.key ? xxChoiceClassification(patch) : c,
    ),
    lifecycles: [...(base.lifecycles ?? []), { ...XX_REVIEW_PROCESS, key: XX_CITY_PROCESS_KEY }],
    localOptions: {
      ...base.localOptions,
      townFacts: [
        ...base.localOptions.townFacts,
        {
          key: XX_PROCEDURE_FACT_KEY,
          label: 'Procedure',
          choices: [
            { key: 'county', label: 'County procedure' },
            { key: 'city', label: 'City procedure' },
          ],
        },
      ],
    },
  }
}
