import type { DbOrTx } from '@/db/client'
import { isApprovingOutcome } from '@/features/appeals/projectFinality'
import { routesServing } from '@/features/appeals/routeClassification'
import { waitingText } from '@/features/appeals/windowStart'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import { type LengthOf, resolvedLength } from '@/features/clocks/resolvedLength'
import { resolveRuleLength } from '@/features/clocks/ruleEngine'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { DecisionClass } from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type {
  AppealNodeKind,
  AppealRoute,
  BoardKind,
  ClockRule,
  DecisionOutcome,
  ProceedingClassification,
  StartEvent,
} from '@/features/packs/schema'
import { routeFromNode } from '@/features/packs/schema/appealRoutes'

export function appealRightsOf(classification: Pick<ProceedingClassification, 'appealRights'>) {
  return classification.appealRights
}

export function appealRightsFor(classificationKey: string): string {
  const found = loadPack().classifications.find((c) => c.key === classificationKey)
  return found === undefined ? '' : appealRightsOf(found)
}

type Side = 'granted' | 'denied'

interface KnownFacts {
  outcome: Side | null
  significant: boolean | null
  originalOutcome: Side | null
  classification: string | null
  decisionClass: DecisionClass | null
}

type Fit = 'no' | 'known' | 'conditional'

interface StatedRoute {
  route: AppealRoute
  conditional: boolean
}

const NO_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

const START_PHRASES: ReadonlyMap<StartEvent, string> = new Map([
  ['board_vote', 'after the vote'],
  ['rehearing_vote', 'after the decision on reconsideration'],
  ['administrative_decision', 'after the decision'],
])

const UNIT_WORDS: ReadonlyMap<LengthOf['unit'], readonly [string, string]> = new Map([
  ['days', ['day', 'days']],
  ['months', ['month', 'months']],
  ['business_days', ['business day', 'business days']],
])

function sideOf(outcome: DecisionOutcome | null): Side | null {
  if (isApprovingOutcome(outcome)) return 'granted'
  return outcome === 'denied' ? 'denied' : null
}

function compare<T>(wanted: T | undefined, known: T | null): Fit {
  if (wanted === undefined) return 'known'
  if (known === null) return 'conditional'
  return wanted === known ? 'known' : 'no'
}

function classFit(wanted: readonly DecisionClass[] | undefined, known: DecisionClass | null): Fit {
  if (wanted === undefined) return 'known'
  if (known === null) return 'conditional'
  return wanted.includes(known) ? 'known' : 'no'
}

function fitOf(when: AppealRoute['when'], facts: KnownFacts): Fit {
  if (when === undefined) return 'known'
  const fits: Fit[] = [
    classFit(when.decisionClass, facts.decisionClass),
    compare(when.outcome, facts.outcome),
    compare(when.significant, facts.significant),
    compare(when.originalOutcome, facts.originalOutcome),
    compare(when.finalReviewBoard, null),
    compare(when.linkedComponent, null),
  ]
  if (fits.includes('no')) return 'no'
  return fits.includes('conditional') ? 'conditional' : 'known'
}

function specificity(when: AppealRoute['when']): number {
  if (when === undefined) return 0
  return [
    when.outcome,
    when.significant,
    when.originalOutcome,
    when.finalReviewBoard,
    when.linkedComponent,
    when.decisionClass,
  ].filter((v) => v !== undefined).length
}

function routesFrom(kind: AppealNodeKind, facts: KnownFacts): StatedRoute[] {
  const from = routesServing(
    activePack().appealRoutes.filter((r) => routeFromNode(r) === kind),
    facts.classification,
  )
  const fits = new Map(from.map((r) => [r, fitOf(r.when, facts)]))
  const best = new Map<AppealNodeKind | null, AppealRoute>()
  for (const route of from) {
    if (fits.get(route) !== 'known') continue
    const held = best.get(route.node)
    if (held === undefined || specificity(route.when) > specificity(held.when))
      best.set(route.node, route)
  }
  return from.flatMap((route): StatedRoute[] => {
    const fit = fits.get(route)
    if (fit === 'conditional') return [{ route, conditional: true }]
    return fit === 'known' && best.get(route.node) === route ? [{ route, conditional: false }] : []
  })
}

function clockRule(key: string | null): ClockRule | null {
  if (key === null) return null
  const rule = ruleByKey(loadPack(), key)
  return rule.kind === 'clock' ? rule : null
}

function packLength(rule: ClockRule): LengthOf {
  const settingKey = 'fromSetting' in rule.length ? rule.length.fromSetting : null
  const setting = settingKey === null ? null : ruleByKey(loadPack(), settingKey)
  const { unit, value } = resolveRuleLength(rule, NO_FACTS, setting, undefined)
  return { unit, value }
}

function lengthWords({ unit, value }: LengthOf): string {
  const [one, many] = UNIT_WORDS.get(unit) ?? ['day', 'days']
  return `${value} ${value === 1 ? one : many}`
}

function startPhrase(event: StartEvent): string {
  return waitingText(event) ?? START_PHRASES.get(event) ?? 'after the decision'
}

function sentenceOf(
  { route, conditional }: StatedRoute,
  lengths: ReadonlyMap<string, LengthOf>,
): string | null {
  const rule = clockRule(route.windowRuleKey)
  if (rule === null) return null
  const length = lengthWords(lengths.get(rule.key) ?? packLength(rule))
  const window = `within ${length} ${startPhrase(rule.startEvent)} (${rule.citation.label}).`
  return conditional && route.when !== undefined
    ? `If ${route.when.label}: ${rule.label}, ${window}`
    : `${rule.label}: ${window}`
}

interface StatedDecision {
  kind: AppealNodeKind
  outcome: DecisionOutcome | null
  significant: boolean | null
  classification?: string | null
  decisionClass?: DecisionClass | null
}

function statedRoutes(decision: StatedDecision): StatedRoute[] {
  const side = sideOf(decision.outcome)
  const classification = decision.classification ?? null
  const decisionClass = decision.decisionClass ?? null
  const direct = routesFrom(decision.kind, {
    outcome: side,
    significant: decision.significant,
    originalOutcome: null,
    classification,
    decisionClass,
  })
  if (!direct.some(({ route }) => route.node === 'rehearing_motion')) return direct
  return [
    ...direct,
    ...routesFrom('rehearing_outcome', {
      outcome: null,
      significant: null,
      originalOutcome: side,
      classification,
      decisionClass,
    }),
  ]
}

function sentencesFor(decision: StatedDecision, lengths: ReadonlyMap<string, LengthOf>): string {
  return statedRoutes(decision)
    .map((stated) => sentenceOf(stated, lengths))
    .filter((s): s is string => s !== null)
    .join(' ')
}

export function appealRightsFromRoutes(
  decisionKind: AppealNodeKind,
  outcome: DecisionOutcome | null,
  significant: boolean | null,
  lengths: ReadonlyMap<string, LengthOf> = new Map(),
): string {
  return sentencesFor({ kind: decisionKind, outcome, significant }, lengths)
}

export function appealRightsOfDecision(decision: Omit<StatedDecision, 'classification'>): string {
  return sentencesFor(decision, new Map())
}

export async function townAppealRightsFromRoutes(
  db: DbOrTx,
  decision: StatedDecision,
  signal: AbortSignal,
  applicationId?: string,
): Promise<string> {
  const lengths = new Map<string, LengthOf>()
  for (const { route } of statedRoutes(decision)) {
    const rule = clockRule(route.windowRuleKey)
    if (rule !== null && 'fromSetting' in rule.length)
      lengths.set(rule.key, await resolvedLength(db, rule, signal, applicationId))
  }
  return sentencesFor(decision, lengths)
}

export async function appealRightsForDecision(
  db: DbOrTx,
  classificationKey: string,
  decision: Omit<StatedDecision, 'classification'>,
  signal: AbortSignal,
  applicationId?: string,
): Promise<string> {
  const stated = appealRightsFor(classificationKey)
  return stated === ''
    ? await townAppealRightsFromRoutes(
        db,
        { ...decision, classification: classificationKey },
        signal,
        applicationId,
      )
    : stated
}
