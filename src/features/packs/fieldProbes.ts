import { abutterProbes } from '@/features/packs/probes/abutterProbes'
import { appealRouteProbes } from '@/features/packs/probes/appealRouteProbes'
import { areaKindProbes } from '@/features/packs/probes/areaKindProbes'
import { boardProbes } from '@/features/packs/probes/boardProbes'
import { cancelProbes } from '@/features/packs/probes/cancelProbes'
import { citationProbes } from '@/features/packs/probes/citationProbes'
import { clockProbes } from '@/features/packs/probes/clockProbes'
import { clockShapeProbes } from '@/features/packs/probes/clockShapeProbes'
import { contractProbes } from '@/features/packs/probes/contractProbes'
import { decisionProbes } from '@/features/packs/probes/decisionProbes'
import { deliveryProbes } from '@/features/packs/probes/deliveryProbes'
import { disclosureProbes } from '@/features/packs/probes/disclosureProbes'
import { enforcementProbes } from '@/features/packs/probes/enforcementProbes'
import { factProbes } from '@/features/packs/probes/factProbes'
import { followUpProbes } from '@/features/packs/probes/followUpProbes'
import { gateConditionProbes } from '@/features/packs/probes/gateConditionProbes'
import { gateFactProbes } from '@/features/packs/probes/gateFactProbes'
import { holdKindProbes } from '@/features/packs/probes/holdKindProbes'
import { lifecycleProbes } from '@/features/packs/probes/lifecycleProbes'
import { linkKindConditionProbes } from '@/features/packs/probes/linkKindConditionProbes'
import { linkKindProbes } from '@/features/packs/probes/linkKindProbes'
import { localOptionProbes } from '@/features/packs/probes/localOptionProbes'
import { noDueClockProbes } from '@/features/packs/probes/noDueClockProbes'
import { noticeClockProbes } from '@/features/packs/probes/noticeClockProbes'
import { noticeShapeProbes } from '@/features/packs/probes/noticeShapeProbes'
import { otherProbes } from '@/features/packs/probes/otherProbes'
import { penaltyProbes } from '@/features/packs/probes/penaltyProbes'
import type { FieldProbe } from '@/features/packs/probes/probe'
import { seriesProbes } from '@/features/packs/probes/seriesProbes'
import { slotFactProbes } from '@/features/packs/probes/slotFactProbes'
import { slotProbes } from '@/features/packs/probes/slotProbes'
import { vestingKindProbes } from '@/features/packs/probes/vestingKindProbes'
import { vocabularyProbes } from '@/features/packs/probes/vocabulary'

export type { FieldProbe } from '@/features/packs/probes/probe'

export const FIELD_PROBES: Record<string, FieldProbe> = {
  ...clockProbes(),
  ...clockShapeProbes(),
  ...noDueClockProbes(),
  ...cancelProbes(),
  ...boardProbes(),
  ...decisionProbes(),
  ...deliveryProbes(),
  ...abutterProbes(),
  ...otherProbes(),
  ...seriesProbes(),
  ...enforcementProbes(),
  ...penaltyProbes(),
  ...gateConditionProbes(),
  ...localOptionProbes(),
  ...contractProbes(),
  ...noticeShapeProbes(),
  ...citationProbes(),
  ...noticeClockProbes(),
  ...followUpProbes(),
  ...factProbes(),
  ...lifecycleProbes(),
  ...gateFactProbes(),
  ...slotFactProbes(),
  ...holdKindProbes(),
  ...slotProbes(),
  ...vestingKindProbes(),
  ...areaKindProbes(),
  ...appealRouteProbes(),
  ...linkKindProbes(),
  ...linkKindConditionProbes(),
  ...disclosureProbes(),
  ...vocabularyProbes(),
}
