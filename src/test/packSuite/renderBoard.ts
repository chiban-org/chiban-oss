import { recipientRoleLabel } from '@/features/abutters/recipientRoleLabels'
import { RecipientRoleSchema } from '@/features/abutters/roles'
import { channelLabel } from '@/features/notices/channels'
import { type Pack, ruleByKey } from '@/features/packs/loadPack'

const TOWN_SETTING_LABEL = 'Town notice setting'

export interface NoticeItemRow {
  readonly requirementKey: string
  readonly requirementVersion: number
  readonly source: 'pack_rule' | 'town_setting'
  readonly channel: string
  readonly recipientName: string | null
  readonly roles: readonly string[]
  readonly dueOn: string
  readonly countingMethod: string
}

export function noticeRows(items: readonly NoticeItemRow[], pack: Pack): string[][] {
  return items.map((item) => [
    item.source === 'town_setting'
      ? TOWN_SETTING_LABEL
      : ruleByKey(pack, item.requirementKey, item.requirementVersion).label,
    channelLabel(item.channel),
    item.recipientName ?? 'none',
    item.roles.length === 0
      ? 'none'
      : item.roles
          .map((role) => recipientRoleLabel(RecipientRoleSchema.parse(role)))
          .sort()
          .join(', '),
    item.dueOn,
    item.countingMethod,
  ])
}
