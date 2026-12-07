import { afterEach, describe, expect, it } from 'vitest'
import type { Capability } from '@/constants/capabilities'
import { DEFAULT_GRANTS } from '@/features/authz/defaultGrants'
import { setActivePackForTest } from '@/features/packs/registry'
import { mayOpen, navItemsFor } from '@/features/staffNav/navItems'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_TOWN_CASE_PACK } from '@/test/packs/xx/townCase'

const HREF = '/staff/town-cases'

const staff = {
  roles: ['staff' as const],
  capabilities: new Set<Capability>(DEFAULT_GRANTS.staff ?? []),
}

const hrefs = () => navItemsFor(staff).map((i) => i.href)

afterEach(() => {
  setActivePackForTest(null)
})

describe('the town cases entry in the staff navigation', () => {
  it('shows town cases to staff when state law declares a kind of town case', () => {
    setActivePackForTest(XX_TOWN_CASE_PACK)
    expect(hrefs()).toContain(HREF)
    expect(mayOpen(HREF, staff)).toBe(true)
  })

  it('leaves it out when state law declares none', () => {
    setActivePackForTest(XX_PACK)
    expect(hrefs()).not.toContain(HREF)
  })
})
