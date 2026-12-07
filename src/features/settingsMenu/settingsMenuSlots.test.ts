import { describe, expect, it } from 'vitest'
import type { Capability } from '@/constants/capabilities'
import type { Role } from '@/constants/roles'
import { DEFAULT_GRANTS } from '@/features/authz/defaultGrants'
import { withPackForTest } from '@/features/packs/registry'
import { SETTINGS_KEYWORDS } from '@/features/settingsMenu/settingsKeywords'
import { settingsMenuFor } from '@/features/settingsMenu/settingsMenu'
import { XX_PACK } from '@/test/packs/xx'
import { XX_ORDERING_SLOTS } from '@/test/packs/xx/orderingSlots'
import { XX_PARTY_SLOTS } from '@/test/packs/xx/partySlots'
import { XX_VERMONT_SLOTS } from '@/test/packs/xx/slots'

const GRANTS = new Map(Object.entries(DEFAULT_GRANTS))
const AUTHORITY = '/staff/settings/authority'
const REVIEW_ORDER = '/staff/settings/review-order'

function menuOf(role: Role) {
  return settingsMenuFor({
    roles: [role],
    capabilities: new Set<Capability>(GRANTS.get(role) ?? []),
  })
}

const listed = (href: string) => menuOf('admin').some((i) => i.href === href)

describe('deciding authorities in settings', () => {
  it('lists the page under boards, with its keywords, when the pack has a slot the town binds', () =>
    withPackForTest(XX_VERMONT_SLOTS, () => {
      expect(menuOf('admin').find((i) => i.href === AUTHORITY)).toMatchObject({
        label: 'Deciding authorities',
        group: 'boards',
      })
      expect(SETTINGS_KEYWORDS.get(AUTHORITY)).toBe(
        'deciding authority board bylaw development review board hearing examiner plat slot',
      )
      expect(menuOf('staff').some((i) => i.href === AUTHORITY)).toBe(false)
    }))

  it('leaves it out when every slot is bound on the case', () =>
    withPackForTest(XX_PARTY_SLOTS, () => expect(listed(AUTHORITY)).toBe(false)))

  it('leaves it out when the pack has no slots', () =>
    withPackForTest(XX_PACK, () => expect(listed(AUTHORITY)).toBe(false)))
})

describe('combined review order in settings', () => {
  it('lists the page under town rules, with its keywords, when the pack has a review order', () =>
    withPackForTest(XX_ORDERING_SLOTS, () => {
      expect(menuOf('admin').find((i) => i.href === REVIEW_ORDER)).toMatchObject({
        label: 'Combined review order',
        group: 'townRules',
      })
      expect(SETTINGS_KEYWORDS.get(REVIEW_ORDER)).toBe(
        'combined review order sequence site plan conditional use before after',
      )
    }))

  it('leaves it out when the pack has no review order', () =>
    withPackForTest(XX_PACK, () => expect(listed(REVIEW_ORDER)).toBe(false)))
})
