import { describe, expect, it } from 'vitest'
import type { Capability } from '@/constants/capabilities'
import type { Role } from '@/constants/roles'
import { DEFAULT_GRANTS } from '@/features/authz/defaultGrants'
import { withPackForTest } from '@/features/packs/registry'
import { SETTINGS_KEYWORDS } from '@/features/settingsMenu/settingsKeywords'
import { settingsMenuFor } from '@/features/settingsMenu/settingsMenu'
import { XX_PACK } from '@/test/packs/xx'
import { XX_AREAS } from '@/test/packs/xx/areas'

const GRANTS = new Map(Object.entries(DEFAULT_GRANTS))
const HREF = '/staff/settings/areas'

function menuOf(role: Role) {
  return settingsMenuFor({
    roles: [role],
    capabilities: new Set<Capability>(GRANTS.get(role) ?? []),
  })
}

describe('jurisdiction areas in settings', () => {
  it('lists the page under town rules, with its keywords, when the pack draws areas', () =>
    withPackForTest(XX_AREAS, () => {
      expect(menuOf('admin').find((i) => i.href === HREF)).toMatchObject({
        label: 'Jurisdiction areas',
        group: 'townRules',
      })
      expect(SETTINGS_KEYWORDS.get(HREF)).toBe(
        'jurisdiction area extraterritorial etj city limits parcel boundary release',
      )
      expect(menuOf('staff').some((i) => i.href === HREF)).toBe(false)
    }))

  it('leaves the page out of the menu when the pack draws no areas', () =>
    withPackForTest(XX_PACK, () =>
      expect(menuOf('admin').some((i) => i.href === HREF)).toBe(false),
    ))
})
