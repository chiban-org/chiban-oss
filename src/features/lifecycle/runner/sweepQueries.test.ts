import { describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { activePack } from '@/features/packs/registry'
import type { CivilDate } from '@/types/civilDate'
import { sweepLifecycleOutcomes } from './sweep'

const signal = new AbortController().signal
const today = '2027-06-01' as CivilDate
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

  it('fires no lifecycle outcome without a query', async () =>
    expect(await sweepLifecycleOutcomes(unqueryable, today, signal)).toEqual({
      fired: [],
      noOutcome: [],
      feesDeferred: [],
      failures: [],
    }))
})
