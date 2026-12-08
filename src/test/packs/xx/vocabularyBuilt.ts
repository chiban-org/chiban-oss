import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import {
  withAgreement,
  withInstanceClock,
  withLimitation,
  withTimedClocks,
  XX_AGREEMENT,
  XX_INSTANCES_CASE,
  XX_LIMITATION_CASE,
  XX_TIMED_CASE,
} from './vocabulary/clockStarts'
import {
  xxFeesBarredPack,
  xxRateRefundPack,
  xxRefundByDecisionFormPack,
  xxRefundOnAbandonPack,
  xxRefundPack,
} from './vocabulary/refunds'
import { xxDeemedPack } from './vocabulary/votesDeemed'
import { XX_CHILD_SUPERSEDES_PARENT, XX_SERVICE_AND_PAYMENT_STEPS } from './vocabularyGaps'
import { XX_ROUTE_FIELDS } from './vocabularyRoutes'

export const XX_CLOCK_STARTS_PACK: StatePack = (() => {
  const clocked = withInstanceClock(withTimedClocks(withLimitation(withAgreement(XX_PACK))))
  return {
    ...clocked,
    manifest: {
      ...clocked.manifest,
      lifecycles: [
        ...(clocked.manifest.lifecycles ?? []),
        XX_AGREEMENT,
        XX_LIMITATION_CASE,
        XX_TIMED_CASE,
        XX_INSTANCES_CASE,
      ],
    },
  }
})()

export const XX_REFUND_PACKS: readonly StatePack[] = [
  xxRefundPack('met_late'),
  xxFeesBarredPack(),
  xxRefundOnAbandonPack(),
  xxRefundByDecisionFormPack(),
  xxRateRefundPack(),
  xxDeemedPack({ requires: ['reasons'] }),
  xxDeemedPack({ blocked: true }),
]

export const XX_BUILT_PACKS: readonly StatePack[] = [
  XX_CLOCK_STARTS_PACK,
  XX_CHILD_SUPERSEDES_PARENT,
  XX_SERVICE_AND_PAYMENT_STEPS,
  XX_ROUTE_FIELDS,
  ...XX_REFUND_PACKS,
]
