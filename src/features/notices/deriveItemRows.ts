import type { noticeItems } from '@/db/schema'
import type { BoardSettingsBody } from '@/features/boards/boardSettingsSchema'
import type { NoticeChannel } from '@/features/notices/channels'
import type { PlannedRequirement } from '@/features/notices/requirementPlan'
import type { NoticeRequirementRule } from '@/features/packs/schema'

export type ItemRow = typeof noticeItems.$inferInsert
export type PublicNotice = BoardSettingsBody['boards'][number]['publicNotice']

const BULLETIN_KEY = 'town.notice.bulletin_board'
const WEBSITE_KEY = 'town.notice.website'

export function publicName(
  channel: NoticeChannel,
  notice: PublicNotice | null,
  signAddress: string | null = null,
): string | null {
  if (channel === 'newspaper') return notice?.newspaper ?? null
  if (channel === 'on_property_sign') return signAddress
  return null
}

export function rowFor(
  rule: NoticeRequirementRule,
  plan: PlannedRequirement,
  setId: string,
  extra: Pick<ItemRow, 'recipientKey' | 'recipientName' | 'recipientAddress' | 'roles'>,
): ItemRow {
  return {
    setId,
    requirementKey: rule.key,
    requirementVersion: rule.version,
    source: 'pack_rule',
    channel: plan.channel,
    dueOn: plan.dueOn,
    recommendedOn: plan.recommendedBy,
    earliestOn: plan.earliestOn,
    countingMethod: plan.countingMethod,
    ...extra,
  }
}

export function townExtras(
  setId: string,
  plan: PlannedRequirement,
  notice: PublicNotice,
): ItemRow[] {
  const base = {
    setId,
    requirementVersion: 1,
    source: 'town_setting' as const,
    dueOn: plan.dueOn,
    recommendedOn: plan.recommendedBy,
    earliestOn: null,
    countingMethod: plan.countingMethod,
    recipientKey: null,
    recipientAddress: null,
    roles: [],
  }
  const boards = notice.bulletinBoards.map(
    (name): ItemRow => ({
      ...base,
      requirementKey: BULLETIN_KEY,
      channel: 'bulletin_board',
      recipientName: name,
    }),
  )
  const website: ItemRow[] =
    notice.websiteUrl === null
      ? []
      : [
          {
            ...base,
            requirementKey: WEBSITE_KEY,
            channel: 'website',
            recipientName: notice.websiteUrl,
          },
        ]
  return [...boards, ...website]
}
