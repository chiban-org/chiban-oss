import type { BoardType } from './boardTypes'
import type { CitationRule } from './enforcement'
import type { LocalOptionsDeclaration } from './localOptions'
import type { PackRule } from './manifest'
import type { ClockRule } from './rules'

interface ClockShape {
  field: 'responseRuleKey' | 'hearingNoticeRuleKey' | 'appealRuleKey'
  clockType: ClockRule['clockType']
  startEvent: ClockRule['startEvent']
  direction: ClockRule['direction']
}

const CLOCK_SHAPES: readonly ClockShape[] = [
  {
    field: 'responseRuleKey',
    clockType: 'action_due',
    startEvent: 'citation_issued',
    direction: 'after',
  },
  {
    field: 'hearingNoticeRuleKey',
    clockType: 'notice_lead',
    startEvent: 'citation_hearing_scheduled',
    direction: 'before',
  },
  {
    field: 'appealRuleKey',
    clockType: 'filing_window',
    startEvent: 'final_order_entered',
    direction: 'after',
  },
]

function inPlainDays(clock: ClockRule): boolean {
  const length = clock.length
  return (
    length.unit === 'days' &&
    !('cases' in length) &&
    !('fromSetting' in length) &&
    !('earlierOfNextRegularMeeting' in length)
  )
}

function fits(clock: PackRule | undefined, shape: ClockShape): boolean {
  if (clock?.kind !== 'clock') return false
  return (
    clock.clockType === shape.clockType &&
    clock.startEvent === shape.startEvent &&
    clock.direction === shape.direction &&
    inPlainDays(clock)
  )
}

function clockIssues(rule: CitationRule, byKey: ReadonlyMap<string, PackRule>): string[] {
  return CLOCK_SHAPES.flatMap((shape) => {
    const key = rule[shape.field]
    return fits(byKey.get(key), shape)
      ? []
      : [
          `citation ${rule.key} ${shape.field} ${key} must be ${shape.clockType === 'action_due' ? 'an' : 'a'} ${shape.clockType} clock started by ${shape.startEvent}, counted ${shape.direction}, in days`,
        ]
  })
}

function optionIssues(rule: CitationRule, declared: ReadonlySet<string>): string[] {
  const offers = rule.offers.flatMap((offer) =>
    offer.when
      .filter((c) => !declared.has(c.option))
      .map(
        (c) => `citation ${rule.key} offer ${offer.key} names undeclared local option ${c.option}`,
      ),
  )
  const switchOption = rule.responseBusinessDaysWhen?.option
  const businessDays =
    switchOption === undefined || declared.has(switchOption)
      ? []
      : [
          `citation ${rule.key} responseBusinessDaysWhen names undeclared local option ${switchOption}`,
        ]
  return [...offers, ...businessDays]
}

export function citationIssues(
  rules: readonly PackRule[],
  boardTypes: readonly BoardType[],
  options: LocalOptionsDeclaration,
): string[] {
  const citations = rules.filter((r): r is CitationRule => r.kind === 'citation')
  if (citations.length === 0) return []
  const keys = [...new Set(citations.map((r) => r.key))]
  const byKey = new Map(rules.map((r) => [r.key, r] as const))
  const declared = new Set(options.options.map((o) => o.key))
  const enforcementBoards = boardTypes.filter((b) => b.function === 'enforcement').length
  const perRule = citations.flatMap((rule) => [
    ...clockIssues(rule, byKey),
    ...(enforcementBoards === 1
      ? []
      : [`citation ${rule.key} needs exactly one board type with function enforcement`]),
    ...optionIssues(rule, declared),
  ])
  const many =
    keys.length > 1
      ? [`a pack declares at most one citation rule key; found ${keys.join(', ')}`]
      : []
  return [...new Set([...perRule, ...many])]
}
