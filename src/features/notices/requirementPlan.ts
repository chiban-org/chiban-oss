import type { RecipientRole } from '@/features/abutters/roles'
import { computeDue, type DueInput } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { dueInputFor, resolveRuleLength } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { DeterminationFlags } from '@/features/determinations/flags'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { NOTICE_ACT_IN_TOWN_OFFICE, type NoticeChannel } from '@/features/notices/channels'
import { applies } from '@/features/notices/requirementsFor'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule, LocalOptionValues, NoticeRequirementRule } from '@/features/packs/schema'
import { addDays, type CivilDate } from '@/types/civilDate'

const EMPTY_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

export interface PlannedRequirement {
  channel: NoticeChannel
  recipients: { roles: RecipientRole[] } | { public: true }
  dueOn: CivilDate
  recommendedBy: CivilDate | null
  earliestOn: CivilDate | null
  leadDays: number
  leadSource: 'pack_rule' | 'town_setting'
  countingMethod: string
}

export interface PlanInput {
  hearingDate: CivilDate
  calendar: TownCalendar
  flags: DeterminationFlags
  townLeadDays: Record<string, number>
  publicChoice: 'public_posting' | 'newspaper' | null
  stage?: NoticeRequirementRule['stage']
  options?: LocalOptionValues
}

function channelOf(rule: NoticeRequirementRule, choice: PlanInput['publicChoice']): NoticeChannel {
  if (typeof rule.channel === 'string') return rule.channel
  const options = rule.channel.townChoice
  const [first] = options
  return choice !== null && options.includes(choice) ? choice : (first ?? 'public_posting')
}

function determinationsOf(flags: DeterminationFlags): Record<string, boolean> {
  return Object.fromEntries(
    Object.entries(flags).flatMap(([key, value]) => (value === null ? [] : [[key, value]])),
  )
}

export function noticeLeadInput(
  lead: ClockRule,
  length: DueInput['length'],
  event: { on: CivilDate; calendar: TownCalendar },
  channels: readonly NoticeChannel[],
): DueInput {
  const base = dueInputFor(lead, length, event.on, event.calendar)
  const doneElsewhere =
    channels.length > 0 && channels.every((channel) => !NOTICE_ACT_IN_TOWN_OFFICE[channel])
  return lead.direction === 'before' && doneElsewhere
    ? { ...base, officeClosureRelief: false }
    : base
}

export function channelsLedBy(leadRuleKey: string): NoticeChannel[] {
  return loadPack().rules.flatMap((rule) => {
    if (rule.kind !== 'notice_requirement' || rule.leadRuleKey !== leadRuleKey) return []
    return typeof rule.channel === 'string' ? [rule.channel] : [...rule.channel.townChoice]
  })
}

export function planRequirement(
  rule: NoticeRequirementRule,
  input: PlanInput,
): PlannedRequirement | null {
  const options = input.options ?? {}
  if (!applies(rule, input.flags, input.stage ?? 'before_hearing', options)) return null
  const lead = ruleByKey(loadPack(), rule.leadRuleKey)
  if (lead.kind !== 'clock') return null
  const length = resolveRuleLength(
    lead,
    { ...EMPTY_FACTS, determinations: determinationsOf(input.flags), localOptions: options },
    'fromSetting' in lead.length ? ruleByKey(loadPack(), lead.length.fromSetting) : null,
    input.townLeadDays[lead.key],
  )
  const channel = channelOf(rule, input.publicChoice)
  const dueInput = noticeLeadInput(
    lead,
    { unit: length.unit, value: length.value },
    { on: input.hearingDate, calendar: input.calendar },
    [channel],
  )
  const result = computeDue(dueInput)
  return {
    countingMethod: describeCounting(dueInput, result),
    channel,
    recipients: rule.recipients,
    dueOn: result.due,
    recommendedBy: result.recommendedBy ?? null,
    earliestOn:
      rule.earliestBefore === undefined
        ? null
        : addDays(input.hearingDate, -rule.earliestBefore.value),
    leadDays: length.value,
    leadSource: length.source,
  }
}
