import type { RecipientRole } from '@/features/abutters/roles'
import { describeCounting } from '@/features/clocks/describeCounting'
import { computeRuleDue, resolveRuleLength } from '@/features/clocks/ruleEngine'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { NoticeChannel } from '@/features/notices/channels'
import { applies } from '@/features/notices/requirementsFor'
import { packHolidayCalendar } from '@/features/packs/holidays'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { NoticeRequirementRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const EMPTY_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

export interface RequirementFlags {
  regionalImpact: boolean
  desWithin: boolean
  sourceWaterArea?: boolean | null
}

export interface PlannedRequirement {
  channel: NoticeChannel
  recipients: { roles: RecipientRole[] } | { public: true }
  dueOn: CivilDate
  leadDays: number
  leadSource: 'pack_rule' | 'town_setting'
  countingMethod: string
}

export interface PlanInput {
  hearingDate: CivilDate
  flags: RequirementFlags
  townLeadDays: Record<string, number>
  publicChoice: 'public_posting' | 'newspaper' | null
  stage?: NoticeRequirementRule['stage']
}

function channelOf(rule: NoticeRequirementRule, choice: PlanInput['publicChoice']): NoticeChannel {
  if (typeof rule.channel === 'string') return rule.channel
  const options = rule.channel.townChoice
  const [first] = options
  return choice !== null && options.includes(choice) ? choice : (first ?? 'public_posting')
}

export function planRequirement(
  rule: NoticeRequirementRule,
  input: PlanInput,
): PlannedRequirement | null {
  if (!applies(rule, input.flags, input.stage ?? 'before_hearing')) return null
  const lead = ruleByKey(loadPack(), rule.leadRuleKey)
  if (lead.kind !== 'clock') return null
  const length = resolveRuleLength(
    lead,
    EMPTY_FACTS,
    'fromSetting' in lead.length ? ruleByKey(loadPack(), lead.length.fromSetting) : null,
    input.townLeadDays[lead.key],
  )
  const holidays = packHolidayCalendar()
  const counting = activePack().counting
  const { due } = computeRuleDue(lead, length, input.hearingDate, holidays, counting)
  return {
    countingMethod: describeCounting(
      {
        start: input.hearingDate,
        length: { unit: length.unit, value: length.value },
        direction: lead.direction,
        clockType: lead.clockType,
        holidays,
        policy: counting,
      },
      { due, rolledFrom: null },
    ),
    channel: channelOf(rule, input.publicChoice),
    recipients: rule.recipients,
    dueOn: due,
    leadDays: length.value,
    leadSource: length.source,
  }
}
