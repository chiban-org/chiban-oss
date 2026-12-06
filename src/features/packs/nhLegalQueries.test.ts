import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { emitFinalActionTaken } from '@/features/applications/finalAction'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { redateOpenCitationResponses } from '@/features/citations/closureRedate'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { startClocksWhenPackUses } from '@/features/clocks/startClocks'
import { planDeliveries } from '@/features/decisions/delivery'
import { loadDeliveryGroups } from '@/features/decisions/deliveryView'
import { activePack, withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { markUnrecordedVoid } from '@/jobs/clocksDaily'
import type { CivilDate } from '@/types/civilDate'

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

describe('legal features under the New Hampshire pack', () => {
  it('runs on the New Hampshire pack', () => {
    expect(activePack().manifest.id).toBe('nh')
  })

  it('fires nothing by operation of law without a query', async () => {
    expect(await fireAutomaticOutcomes(unqueryable, today, signal)).toEqual({
      fired: [],
      noticeOverdue: [],
      failures: [],
      noOutcome: [],
      feesDeferred: [],
    })
  })

  it('voids no unrecorded variance without a query', async () => {
    expect(await markUnrecordedVoid(unqueryable, today, signal)).toEqual({ voided: [] })
  })

  it('plans and lists no decision deliveries without a query', async () => {
    await planDeliveries(unqueryable, { decisionId: 'any-decision' }, signal)
    await planDeliveries(unqueryable, { appealNodeId: 'any-node' }, signal)
    expect(await loadDeliveryGroups(unqueryable, 'any-application', signal)).toEqual([])
  })

  it('starts no final action clock without a query', async () =>
    await expect(
      emitFinalActionTaken(
        unqueryable,
        { applicationId: 'any', on: today, outcome: 'approved' },
        signal,
      ),
    ).resolves.toBeUndefined())

  it('starts no clocks when a hearing is held, without a query, when the pack declares no lifecycle', async () => {
    await withPackForTest(WITHOUT_LIFECYCLES, () =>
      startClocksWhenPackUses(unqueryable, 'any-application', 'hearing_held', today, signal),
    )
  })

  it('enters no citation default order without a query', async () => {
    expect(await enterDefaultFinalOrders(unqueryable, today, signal)).toEqual({
      entered: [],
      failures: [],
    })
  })

  it('re-dates no citation response without a query', async () => {
    const calendar = {} as Parameters<typeof redateOpenCitationResponses>[1]
    expect(await redateOpenCitationResponses(unqueryable, calendar, signal)).toEqual([])
  })
})
