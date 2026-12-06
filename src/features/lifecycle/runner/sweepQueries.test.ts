import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { activePack, withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { sweepLifecycleOutcomes } from './sweep'

const signal = new AbortController().signal
const today = '2027-06-01' as CivilDate
const WITHOUT_LIFECYCLES: StatePack = {
  ...NH_PACK,
  manifest: {
    ...NH_PACK.manifest,
    lifecycles: [],
    switches: [],
    classifications: NH_PACK.manifest.classifications.map(
      ({ lifecycleKey: _lifecycleKey, ...rest }) => rest,
    ),
    rules: NH_PACK.manifest.rules.map((r) =>
      r.kind === 'clock' && r.consequence.kind === 'lifecycle_outcome'
        ? { ...r, consequence: { kind: 'none_stated' as const, text: r.consequence.text } }
        : r,
    ),
  },
}
const unqueryable = new Proxy(
  {},
  {
    get() {
      throw new Error('the database was queried')
    },
  },
) as Tx

describe('lifecycle outcomes under the New Hampshire pack', () => {
  it('runs on the New Hampshire pack', () => {
    expect(activePack().manifest.id).toBe('nh')
  })

  it('fires no lifecycle outcome without a query when the pack declares no lifecycle', async () =>
    expect(
      await withPackForTest(WITHOUT_LIFECYCLES, () =>
        sweepLifecycleOutcomes(unqueryable, today, signal),
      ),
    ).toEqual({
      fired: [],
      noOutcome: [],
      feesDeferred: [],
      failures: [],
    }))
})
