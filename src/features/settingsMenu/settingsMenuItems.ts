import type { Capability } from '@/constants/capabilities'
import { packCitationRule } from '@/features/citations/citationRule'
import { configKindLabel } from '@/features/config/kindLabels'
import { activePack } from '@/features/packs/registry'
import type { SettingsMenuItem } from '@/features/settingsMenu/settingsMenu'
import type { BaseNavAccess } from '@/features/staffNav/navTypes'

const any = (...capabilities: Capability[]): BaseNavAccess => ({
  kind: 'anyCapability',
  capabilities,
})
const all = (...capabilities: Capability[]): BaseNavAccess => ({
  kind: 'allCapabilities',
  capabilities,
})
const config = any('config.edit')
const kind = (key: string) => `/staff/settings/${key}`

export const SETTINGS_MENU_ITEMS: readonly SettingsMenuItem[] = [
  {
    href: '/staff/settings/town-profile',
    label: 'Town profile',
    group: 'town',
    access: config,
    match: [kind('town_profile')],
  },
  {
    href: '/staff/settings/records',
    label: 'Records requests',
    group: 'town',
    access: config,
    shown: () => activePack().recordsRequests.residency !== null,
  },
  {
    href: '/staff/settings/office-closures',
    label: 'Office closures',
    group: 'town',
    access: config,
  },
  {
    href: '/staff/settings/parcel-id-formats',
    label: 'Parcel ID formats',
    group: 'town',
    access: config,
  },
  {
    href: '/staff/settings/letterhead',
    label: 'Letterhead',
    group: 'town',
    access: config,
  },
  {
    href: '/staff/settings/signers',
    label: 'Signers',
    group: 'town',
    access: config,
  },
  {
    href: kind('notification_wording'),
    label: 'Notification wording',
    group: 'town',
    access: config,
  },
  {
    href: kind('application_type'),
    label: 'Application types',
    group: 'permits',
    access: config,
    match: ['/staff/settings/workflow', '/staff/settings/report-fields'],
  },
  {
    href: kind('form'),
    label: 'Forms',
    group: 'permits',
    access: config,
  },
  {
    href: kind('fee_schedule'),
    label: 'Fee schedules',
    group: 'permits',
    access: config,
  },
  {
    href: kind('template'),
    label: 'Templates',
    group: 'permits',
    access: config,
  },
  {
    href: kind('condition_library'),
    label: 'Conditions',
    group: 'permits',
    access: config,
  },
  {
    href: kind('inspection_checklist'),
    label: 'Inspection checklists',
    group: 'permits',
    access: config,
  },
  {
    href: kind('town_rule_setting'),
    label: 'Town rule settings',
    group: 'townRules',
    access: config,
  },
  {
    href: kind('local_code_amendment'),
    label: 'Local code amendments',
    group: 'townRules',
    access: config,
  },
  {
    href: kind('local_options'),
    get label() {
      return configKindLabel('local_options')
    },
    group: 'townRules',
    access: config,
  },
  {
    href: '/staff/settings/state-law',
    label: 'State law',
    group: 'townRules',
    access: config,
  },
  {
    href: '/staff/settings/code-editions',
    label: 'Building code editions',
    group: 'townRules',
    access: config,
  },
  {
    href: '/staff/settings/citation-fines',
    label: 'Citation fine schedule',
    group: 'townRules',
    access: config,
    shown: () => packCitationRule() !== null,
  },
  {
    href: '/staff/settings/areas',
    label: 'Jurisdiction areas',
    group: 'townRules',
    access: config,
    shown: () => (activePack().manifest.areaKinds ?? []).length > 0,
  },
  {
    href: '/staff/settings/review-order',
    label: 'Combined review order',
    group: 'townRules',
    access: config,
    shown: () => (activePack().manifest.orderingSlots ?? []).length > 0,
  },
  {
    href: '/staff/settings/sections',
    label: 'Sections for findings',
    group: 'townRules',
    access: config,
  },
  {
    href: '/staff/settings/boards',
    label: 'Boards',
    group: 'boards',
    access: config,
  },
  {
    href: '/staff/settings/authority',
    label: 'Deciding authorities',
    group: 'boards',
    access: config,
    shown: () => (activePack().manifest.authoritySlots ?? []).some((s) => s.boundBy === 'town'),
  },
  {
    href: kind('board_settings'),
    label: 'Board settings',
    group: 'boards',
    access: config,
  },
  {
    href: kind('regional_contacts'),
    label: 'Regional notice contacts',
    group: 'boards',
    access: config,
  },
  {
    href: kind('review_routes'),
    label: 'Review committee routes',
    group: 'boards',
    access: config,
  },
  {
    href: '/staff/settings/payments',
    label: 'Card payments',
    group: 'money',
    access: config,
    match: [kind('payment_settings')],
  },
  {
    href: '/staff/settings/inspections',
    label: 'Inspection schedule',
    group: 'money',
    access: config,
    match: [kind('inspection_settings')],
  },
  {
    href: '/staff/settings/starters',
    label: 'Starter templates',
    group: 'starters',
    access: config,
  },
  {
    href: '/staff/admin/users',
    label: 'Users',
    group: 'admin',
    access: any('user.manage'),
  },
  {
    href: '/staff/admin/enforcement-officers',
    label: 'Enforcement officers',
    group: 'admin',
    access: config,
  },
  {
    href: '/staff/admin/anonymous-intake',
    label: 'Anonymous intake',
    group: 'admin',
    access: any('anonymous_intake.enable'),
  },
  {
    href: '/staff/admin/export',
    label: 'Data export',
    group: 'admin',
    access: all('config.edit', 'export.download'),
  },
  {
    href: '/staff/admin/backups',
    label: 'Backups',
    group: 'admin',
    access: config,
  },
  {
    href: '/staff/admin/health',
    label: 'Health',
    group: 'admin',
    access: config,
  },
  {
    href: '/staff/admin/cutover',
    label: 'Move open applications over',
    group: 'admin',
    access: all('config.edit', 'cutover.import'),
  },
  {
    href: '/staff/admin/migration',
    label: 'Scanned property files',
    group: 'admin',
    access: all('config.edit', 'document.manage', 'parcel.manage'),
  },
]
