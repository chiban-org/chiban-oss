import { describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { emitFinalActionTaken } from '@/features/applications/finalAction'
import { redateOpenCitationResponses } from '@/features/citations/closureRedate'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { planDeliveries } from '@/features/decisions/delivery'
import { loadDeliveryGroups } from '@/features/decisions/deliveryView'
import { activePack } from '@/features/packs/registry'
import { markUnrecordedVoid } from '@/jobs/clocksDaily'
import type { CivilDate } from '@/types/civilDate'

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

describe('legal features under the New Hampshire pack', () => {
  it('runs on the New Hampshire pack', () => {
    expect(activePack().manifest.id).toBe('nh')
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
