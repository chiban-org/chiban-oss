import { z } from 'zod'
import { type AreaKind, AreaKindSchema } from './areas'
import { type ClockGroup, ClockGroupSchema } from './holdKindFields'
import {
  type AuthoritySlot,
  AuthoritySlotSchema,
  type OrderingSlot,
  OrderingSlotSchema,
} from './slots'
import {
  type SettingKind,
  SettingKindListSchema,
  type VestingKind,
  VestingKindSchema,
} from './vesting'

export const PhaseFourManifestFields = {
  clockGroups: z.array(ClockGroupSchema).optional(),
  vestingKinds: z.array(VestingKindSchema).optional(),
  neverVest: SettingKindListSchema.optional(),
  authoritySlots: z.array(AuthoritySlotSchema).optional(),
  orderingSlots: z.array(OrderingSlotSchema).optional(),
  areaKinds: z.array(AreaKindSchema).optional(),
  defaultArea: z.string().min(1).optional(),
}

export interface PhaseFourManifest {
  clockGroups?: ClockGroup[]
  vestingKinds?: VestingKind[]
  neverVest?: SettingKind[]
  authoritySlots?: AuthoritySlot[]
  orderingSlots?: OrderingSlot[]
  areaKinds?: AreaKind[]
  defaultArea?: string
}
