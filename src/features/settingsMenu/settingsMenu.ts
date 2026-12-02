import { SETTINGS_KEYWORDS } from '@/features/settingsMenu/settingsKeywords'
import { SETTINGS_MENU_ITEMS } from '@/features/settingsMenu/settingsMenuItems'
import { accessAllows } from '@/features/staffNav/access'
import type { BaseNavAccess, NavViewer } from '@/features/staffNav/navTypes'

export const SETTINGS_GROUPS = [
  { key: 'town', label: 'Town' },
  { key: 'permits', label: 'Permits' },
  { key: 'townRules', label: 'Town rules' },
  { key: 'boards', label: 'Boards' },
  { key: 'money', label: 'Money and inspections' },
  { key: 'starters', label: 'Starters' },
  { key: 'admin', label: 'Administration' },
] as const

export type SettingsGroupKey = (typeof SETTINGS_GROUPS)[number]['key']

export interface SettingsMenuItem {
  href: string
  label: string
  group: SettingsGroupKey
  access: BaseNavAccess
  match?: readonly string[]
  shown?: () => boolean
}

export interface SettingsMenuLink {
  href: string
  label: string
  keywords?: string
  match?: readonly string[]
}

export interface SettingsMenuSection {
  key: SettingsGroupKey
  label: string
  items: SettingsMenuLink[]
}

export { SETTINGS_MENU_ITEMS }

export function settingsMenuFor(viewer: NavViewer): SettingsMenuItem[] {
  return SETTINGS_MENU_ITEMS.filter(
    (item) => (item.shown?.() ?? true) && accessAllows(item.access, viewer),
  )
}

export function groupSettingsMenu(items: readonly SettingsMenuItem[]): SettingsMenuSection[] {
  return SETTINGS_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    items: items
      .filter((item) => item.group === group.key)
      .map(({ href, label, match }) => ({
        href,
        label,
        keywords: SETTINGS_KEYWORDS.get(href) ?? '',
        ...(match === undefined ? {} : { match }),
      })),
  })).filter((section) => section.items.length > 0)
}

export function filterSettingsSections(
  sections: readonly SettingsMenuSection[],
  query: string,
): SettingsMenuSection[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return [...sections]
  return sections
    .map((section) =>
      section.label.toLowerCase().includes(needle)
        ? section
        : {
            ...section,
            items: section.items.filter((i) =>
              `${i.label} ${i.keywords ?? ''}`.toLowerCase().includes(needle),
            ),
          },
    )
    .filter((section) => section.items.length > 0)
}
