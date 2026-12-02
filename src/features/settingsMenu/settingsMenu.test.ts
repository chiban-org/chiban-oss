import { describe, expect, it } from 'vitest'
import type { Capability } from '@/constants/capabilities'
import type { Role } from '@/constants/roles'
import { DEFAULT_GRANTS } from '@/features/authz/defaultGrants'
import { packById, withPackForTest } from '@/features/packs/registry'
import { SETTINGS_KEYWORDS } from '@/features/settingsMenu/settingsKeywords'
import {
  filterSettingsSections,
  groupSettingsMenu,
  SETTINGS_MENU_ITEMS,
  settingsMenuFor,
} from '@/features/settingsMenu/settingsMenu'
import { activeHref } from '@/features/staffNav/access'
import { mayOpen } from '@/features/staffNav/navItems'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { XX_RESIDENCY } from '@/test/packs/xx/residency'

const GRANTS = new Map(Object.entries(DEFAULT_GRANTS))

function viewerOf(role: Role) {
  return { roles: [role], capabilities: new Set<Capability>(GRANTS.get(role) ?? []) }
}

function labelsFor(role: Role): string[] {
  return settingsMenuFor(viewerOf(role)).map((i) => i.label)
}

describe('settings menu', () => {
  it('has one entry per href', () => {
    const hrefs = SETTINGS_MENU_ITEMS.map((i) => i.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
  })

  it('shows an admin every settings page, the town group first', () => {
    const labels = labelsFor('admin')
    expect(labels).toHaveLength(SETTINGS_MENU_ITEMS.filter((item) => item.shown?.() ?? true).length)
    expect(labels.slice(0, 7)).toEqual([
      'Town profile',
      'Office closures',
      'Parcel ID formats',
      'Letterhead',
      'Signers',
      'Notification wording',
      'Application types',
    ])
  })

  it('lists Office closures in the town section with its search keywords', () => {
    const sections = groupSettingsMenu(settingsMenuFor(viewerOf('admin')))
    const town = sections.find((s) => s.key === 'town')
    expect(town?.items.find((i) => i.href === '/staff/settings/office-closures')?.label).toBe(
      'Office closures',
    )
    expect(SETTINGS_KEYWORDS.get('/staff/settings/office-closures')).toBe(
      'snow day closed holiday closure office hours deadlines',
    )
    expect(labelsFor('staff')).not.toContain('Office closures')
  })

  it('groups the admin menu in the fixed order', () => {
    const sections = groupSettingsMenu(settingsMenuFor(viewerOf('admin')))
    expect(sections.map((s) => s.label)).toEqual([
      'Town',
      'Permits',
      'Town rules',
      'Boards',
      'Money and inspections',
      'Starters',
      'Administration',
    ])
    expect(sections[2]?.items.map((i) => i.label)).toEqual([
      'Town rule settings',
      'Local code amendments',
      'Building permits and code',
      'State law',
      'Building code editions',
      'Sections for findings',
    ])
  })

  it('leaves the data pages staff can open out of their settings menu', () => {
    expect(labelsFor('staff')).toEqual([])
  })

  it('leaves the data export out of the records custodian settings menu', () => {
    expect(labelsFor('records_custodian')).toEqual([])
  })

  it('shows nothing to roles without any settings page', () => {
    for (const role of ['reviewer', 'inspector', 'finance', 'board_member'] as const) {
      expect(labelsFor(role)).toEqual([])
    }
  })

  it('lists Users under Administration only for user.manage', () => {
    const admin = groupSettingsMenu(settingsMenuFor(viewerOf('admin')))
    const administration = admin.find((s) => s.key === 'admin')?.items.map((i) => i.label)
    expect(administration).toContain('Users')
    expect(mayOpen('/staff/admin/users', viewerOf('admin'))).toBe(true)
    for (const role of ['staff', 'records_custodian', 'finance'] as const) {
      expect(labelsFor(role)).not.toContain('Users')
    }
  })

  it('keeps each admin page gate in mayOpen', () => {
    expect(mayOpen('/staff/admin/anonymous-intake', viewerOf('admin'))).toBe(true)
    expect(mayOpen('/staff/admin/anonymous-intake', viewerOf('staff'))).toBe(false)
    expect(mayOpen('/staff/admin/enforcement-officers', viewerOf('admin'))).toBe(true)
    expect(mayOpen('/staff/admin/enforcement-officers', viewerOf('staff'))).toBe(false)
  })

  it('marks the item that owns a nested settings page as current', () => {
    const items = SETTINGS_MENU_ITEMS
    expect(activeHref('/staff/settings/workflow/BP', items)).toBe(
      '/staff/settings/application_type',
    )
    expect(activeHref('/staff/settings/report-fields/BP', items)).toBe(
      '/staff/settings/application_type',
    )
    expect(activeHref('/staff/settings/form/residential', items)).toBe('/staff/settings/form')
    expect(activeHref('/staff/settings/payment_settings/default', items)).toBe(
      '/staff/settings/payments',
    )
    expect(activeHref('/staff/admin/export/targets', items)).toBe('/staff/admin/export')
    expect(activeHref('/staff/settings/town_profile/default', items)).toBe(
      '/staff/settings/town-profile',
    )
    expect(activeHref('/staff/settings', items)).toBeNull()
  })

  it('filters by item name and keeps a whole group when its name matches', () => {
    const sections = groupSettingsMenu(settingsMenuFor(viewerOf('admin')))
    const fee = filterSettingsSections(sections, ' FEE ')
    expect(fee.flatMap((s) => s.items.map((i) => i.label))).toEqual([
      'Fee schedules',
      'Card payments',
    ])
    const boards = filterSettingsSections(sections, 'boards')
    expect(boards[0]?.items.map((i) => i.label)).toEqual([
      'Boards',
      'Board settings',
      'Regional notice contacts',
      'Review committee routes',
    ])
    expect(filterSettingsSections(sections, 'zzz')).toEqual([])
    const found = (query: string) =>
      filterSettingsSections(sections, query).flatMap((s) => s.items.map((i) => i.label))
    expect(found('convenience fee')).toEqual(['Card payments'])
    expect(found('alert')).toEqual(['Health'])
    expect(found('invite')).toEqual(['Users'])
    expect(filterSettingsSections(sections, '')).toEqual(sections)
  })
})

describe('local options in settings', () => {
  const href = '/staff/settings/local_options'
  const localOptionsItem = () => settingsMenuFor(viewerOf('admin')).find((i) => i.href === href)

  it('lists local options under town rules with the pack title', () => {
    expect(localOptionsItem()).toMatchObject({
      label: 'Building permits and code',
      group: 'townRules',
    })
    withPackForTest(XX_PACK, () => expect(localOptionsItem()?.label).toBe('Local options'))
  })

  it('finds local options by the old words', () => {
    expect(SETTINGS_KEYWORDS.get(href)).toBe(
      'building permits enabled issue code residents threshold local options ordinance',
    )
  })
})

describe('records requests in settings', () => {
  const href = '/staff/settings/records'
  const shownFor = (role: Role) => settingsMenuFor(viewerOf(role)).some((i) => i.href === href)

  it('shows the entry only under a pack with a residency rule', () => {
    withPackForTest(XX_RESIDENCY, () => expect(shownFor('admin')).toBe(true))
    withPackForTest(XX_PACK, () => expect(shownFor('admin')).toBe(false))
    withPackForTest(XX_RESIDENCY, () => expect(shownFor('staff')).toBe(false))
  })

  it('keeps the page closed to everyone under a pack with no residency rule', () => {
    withPackForTest(XX_PACK, () => expect(mayOpen(href, viewerOf('admin'))).toBe(false))
    withPackForTest(XX_RESIDENCY, () => expect(mayOpen(href, viewerOf('admin'))).toBe(true))
  })
})

const NH_AND_ME_ADMIN_HREFS = [
  '/staff/settings/town-profile',
  '/staff/settings/office-closures',
  '/staff/settings/parcel-id-formats',
  '/staff/settings/letterhead',
  '/staff/settings/signers',
  '/staff/settings/notification_wording',
  '/staff/settings/application_type',
  '/staff/settings/form',
  '/staff/settings/fee_schedule',
  '/staff/settings/template',
  '/staff/settings/condition_library',
  '/staff/settings/inspection_checklist',
  '/staff/settings/town_rule_setting',
  '/staff/settings/local_code_amendment',
  '/staff/settings/local_options',
  '/staff/settings/state-law',
  '/staff/settings/code-editions',
  '/staff/settings/sections',
  '/staff/settings/boards',
  '/staff/settings/board_settings',
  '/staff/settings/regional_contacts',
  '/staff/settings/review_routes',
  '/staff/settings/payments',
  '/staff/settings/inspections',
  '/staff/settings/starters',
  '/staff/admin/users',
  '/staff/admin/enforcement-officers',
  '/staff/admin/anonymous-intake',
  '/staff/admin/export',
  '/staff/admin/backups',
  '/staff/admin/health',
  '/staff/admin/cutover',
  '/staff/admin/migration',
]

describe('the citation fine schedule in settings', () => {
  const href = '/staff/settings/citation-fines'
  const adminHrefs = () => settingsMenuFor(viewerOf('admin')).map((i) => i.href)

  it.each(['nh', 'me'])('leaves the %s admin menu as it was', (id) =>
    withPackForTest(packById(id), () => expect(adminHrefs()).toEqual(NH_AND_ME_ADMIN_HREFS)))

  it('shows the entry with its keywords under a pack with a citation rule', () =>
    withPackForTest(XX_CITATION, () => {
      expect(adminHrefs()).toContain(href)
      const item = settingsMenuFor(viewerOf('admin')).find((i) => i.href === href)
      expect(item).toMatchObject({ label: 'Citation fine schedule', group: 'townRules' })
      expect(SETTINGS_KEYWORDS.get(href)).toBe(
        'code enforcement board citation fine schedule civil offense ordinance',
      )
      expect(settingsMenuFor(viewerOf('staff')).some((i) => i.href === href)).toBe(false)
    }))
})
