import { expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_ORDERING_SLOTS } from './orderingSlots'
import { XX_PARTY_SLOTS } from './partySlots'
import { XX_EXAMINER_SLOTS, XX_PLAT_SLOTS, XX_VERMONT_SLOTS } from './slots'

it.each([
  ['vermont', XX_VERMONT_SLOTS],
  ['examiner', XX_EXAMINER_SLOTS],
  ['plat', XX_PLAT_SLOTS],
  ['ordering', XX_ORDERING_SLOTS],
  ['party', XX_PARTY_SLOTS],
])('the %s slot pack passes its schema', (_name, pack) => {
  const parsed = PackManifestSchema.safeParse(pack.manifest)
  expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
})
