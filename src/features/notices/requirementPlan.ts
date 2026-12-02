import type { RecipientRole } from '@/features/abutters/roles'
import { describeCounting } from '@/features/clocks/describeCounting'
import { computeRuleDue, dueInputFor, resolveRuleLength } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { DeterminationFlags } from '@/features/determinations/flags'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { NoticeChannel } from '@/features/notices/channels'
import { applies } from '@/features/notices/requirementsFor'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { LocalOptionValues, NoticeRequirementRule } from '@/features/packs/schema'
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
  const lengthOf = { unit: length.unit, value: length.value }
  const result = computeRuleDue(lead, lengthOf, input.hearingDate, input.calendar)
  return {
    countingMethod: describeCounting(
      dueInputFor(lead, lengthOf, input.hearingDate, input.calendar),
      result,
    ),
    channel: channelOf(rule, input.publicChoice),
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
