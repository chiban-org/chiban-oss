import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { targetsOf } from '@/features/lifecycle/optionalStates'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { effectiveGraph } from '@/features/workflow/effectiveGraph'

export interface PreviewStage {
  key: string
  category: StateCategory | null
}

const ENDINGS_OFF_THE_PATH: readonly StateCategory[] = ['closed_denied', 'closed_other']

export function previewPath(
  lifecycle: Lifecycle | null,
  workflow: ApplicationTypeBody['workflow'],
  switchDefaults: Readonly<Record<string, boolean>>,
): PreviewStage[] {
  const draft: PreviewStage = { key: PRE_FILING_STATE, category: null }
  if (lifecycle === null) return [draft]
  const entered = effectiveGraph(lifecycle, workflow, switchDefaults).states
  const suspensions = lifecycle.transitions
    .filter((t) => t.purpose === 'suspend')
    .flatMap((t) => targetsOf(t))
  return [
    draft,
    ...lifecycle.states
      .filter(
        (s) =>
          entered.includes(s.key) &&
          !suspensions.includes(s.key) &&
          !ENDINGS_OFF_THE_PATH.includes(s.category),
      )
      .map((s) => ({ key: s.key, category: s.category })),
  ]
}
