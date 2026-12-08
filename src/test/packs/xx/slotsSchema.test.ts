import { expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_ORDERING_SLOTS } from './orderingSlots'
import { XX_PARTY_SLOTS } from './partySlots'
import {
  XX_EXAMINER_SLOTS,
  XX_PLAT,
  XX_PLAT_AUTHORITY,
  XX_PLAT_SLOTS,
  XX_VERMONT_SLOTS,
} from './slots'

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

it('refuses a per-area slot named by a lifecycle whose cases have no area', () => {
  const m = XX_PLAT_SLOTS.manifest
  const manifest = {
    ...m,
    lifecycles: (m.lifecycles ?? []).map((l) =>
      l.key === XX_PLAT ? { ...l, caseKind: 'appeal' as const } : l,
    ),
  }
  const parsed = PackManifestSchema.safeParse(manifest)
  expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toContain(
    `authoritySlot ${XX_PLAT_AUTHORITY}: perArea is set, but lifecycle ${XX_PLAT} names it on appeal cases, which carry no area`,
  )
})
