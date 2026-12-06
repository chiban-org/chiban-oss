import { agencyScope, packAgencies } from '@/features/abutters/agencies'
import { primaryAbutterParams, supportsProjection } from '@/features/abutters/packParams'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import { filingLeadRule } from '@/features/boards/filingLead'
import type { BoardRow } from '@/features/boards/townBoards'
import { hasLocalBound } from '@/features/clocks/ruleEngine'
import { scopedSettingKeys } from '@/features/clocks/scopedKeys'
import type {
  NamedChoice,
  ReferenceChoices,
  ReferenceRow,
} from '@/features/config/referenceChoices'
import type { RuleChoiceGroups } from '@/features/config/ruleChoices'
import { TOWN_RULE_BOUNDS } from '@/features/config/townRuleBounds'
import type { FormBuilderData } from '@/features/forms/formReferences'
import type { FormField } from '@/features/forms/formSchema'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { type LocalOptionField, localOptionEditorModel } from '@/features/localOptions/editorModel'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'
import { policyText, ruleSummary } from '@/features/packs/ruleSummary'
import type { AgencyScope, BoardKind, ClockRule, PackRule } from '@/features/packs/schema'
import type { TemplateBuilderData } from '@/features/templates/builderData'
import { MERGE_FIELDS } from '@/features/templates/mergeFields'
import { directIssueSwitchOf, switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'
import { lowerFirst, words } from '@/lib/words'

export interface EditorBoard {
  id: string
  kind: BoardKind
  name: string
  shortName: string
  hasFilingLead: boolean
}

export function editorBoards(rows: readonly BoardRow[]): EditorBoard[] {
  return rows.map((b) => ({
    id: b.id,
    kind: b.kind,
    name: b.name,
    shortName: b.shortName,
    hasFilingLead: boardBehaviour(b.kind).hasFilingLead,
  }))
}

export interface EditorAgency {
  key: string
  label: string
  scope: AgencyScope
}

export function editorAgencies(): EditorAgency[] {
  return packAgencies().map((agency) => ({
    key: agency.key,
    label: agency.label,
    scope: agencyScope(agency),
  }))
}

function directIssueSwitchFor(
  pack: ReturnType<typeof loadPack>,
  classificationKey: string,
): { key: string; default: boolean } | null {
  const lifecycle = lifecycleForClassification(pack, classificationKey)
  const key = lifecycle === null ? null : directIssueSwitchOf(lifecycle)
  return key === null ? null : { key, default: switchDefaultsOf(pack)[key] === true }
}

export interface EditorContext {
  packRules: { key: string; label: string }[]
  classifications: {
    key: string
    label: string
    mandatoryRuleKeys: string[]
    boardKind: string | null
    directIssueSwitch?: { key: string; default: boolean } | null
  }[]
  mergeFields: string[]
  localOptions?: LocalOptionField[]
  ruleGroups?: RuleChoiceGroups
  boards: EditorBoard[]
  agencies?: EditorAgency[]
  reviewers: { id: string; name: string }[]
  townRules: Record<
    string,
    {
      label: string
      policy: string
      settable?: boolean
      scopedByType?: boolean
      unit: string | null
      min?: number
      max?: number
      citation: { label: string; url: string | null }
    }
  >
  references?: ReferenceChoices
  feeQuestions?: NamedChoice[]
  feeUsedBy?: string[]
  formFields?: Record<string, FormField[]>
  form?: FormBuilderData
  template?: TemplateBuilderData
  townName?: string
  townBuffer?: { defaultFt: number | null; maxFt: number }
  filingLeadPackDays?: number | null
  projectionSupported?: boolean
}

interface PackRuleLabelSource {
  key: string
  kind: string
  label: string
  citation: { label: string }
}

function duplicated(labels: string[]): (label: string) => boolean {
  const counts = new Map<string, number>()
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1)
  return (label) => (counts.get(label) ?? 0) > 1
}

function distinctRuleLabels(rules: PackRuleLabelSource[]): EditorContext['packRules'] {
  const sharedName = duplicated(rules.map((r) => r.label))
  const cited = rules.map((r) =>
    sharedName(r.label) ? `${r.label} (${r.citation.label})` : r.label,
  )
  const sharedCitation = duplicated(cited)
  return rules.map((rule, i) => {
    const label = cited[i] ?? rule.label
    if (!sharedCitation(label)) return { key: rule.key, label }
    return {
      key: rule.key,
      label: `${rule.label} (${rule.citation.label}, ${lowerFirst(words(rule.kind))})`,
    }
  })
}

const SETTABLE_POLICIES = ['minimum', 'maximum', 'delegated_choice']

function clockUnit(rule: ClockRule): string | null {
  return 'value' in rule.length || 'fromSetting' in rule.length
    ? rule.length.unit.replaceAll('_', ' ')
    : null
}

function isBoundedClock(rule: PackRule): rule is ClockRule {
  return (
    rule.kind === 'clock' &&
    hasLocalBound(rule) &&
    'value' in rule.length &&
    rule.key !== packRoles().rules.filingLead
  )
}

export function isListedTownRule(rule: PackRule): boolean {
  return rule.kind === 'town_setting' || isBoundedClock(rule)
}

export function isSettableTownRule(rule: PackRule): boolean {
  return isListedTownRule(rule) && SETTABLE_POLICIES.includes(rule.overridePolicy.policy)
}

function townRuleRange(rule: PackRule, unit: string | null): { min: number; max: number } {
  const bounds = TOWN_RULE_BOUNDS[unit === 'months' || unit === 'days' ? unit : 'unitless']
  const policy = rule.overridePolicy
  if (policy.policy === 'minimum')
    return { min: Math.max(bounds.min, policy.floor), max: bounds.max }
  if (policy.policy === 'maximum')
    return { min: bounds.min, max: Math.min(bounds.max, policy.ceiling) }
  if (policy.policy === 'delegated_choice' && policy.range !== undefined) {
    return {
      min: Math.max(bounds.min, policy.range.min),
      max: Math.min(bounds.max, policy.range.max),
    }
  }
  return { min: bounds.min, max: bounds.max }
}

export function feeUsedByLabels(rows: readonly ReferenceRow[], feeScheduleKey: string): string[] {
  const byKey = new Map<string, ApplicationTypeBody>()
  for (const row of rows) {
    if (row.kind !== 'application_type') continue
    if (!byKey.has(row.key) || row.status === 'draft')
      byKey.set(row.key, row.body as ApplicationTypeBody)
  }
  return [...byKey.values()].filter((t) => t.feeScheduleKey === feeScheduleKey).map((t) => t.label)
}

export function editorContext(
  reviewers: { id: string; name: string }[] = [],
  boards: EditorBoard[] = [],
): EditorContext {
  const pack = loadPack()
  const townBuffer = primaryAbutterParams().townBuffer
  const townRules: EditorContext['townRules'] = {}
  const scopedKeys = new Set(
    scopedSettingKeys(
      pack,
      pack.rules.map((r) => r.key),
    ),
  )
  for (const rule of pack.rules) {
    if (!isListedTownRule(rule)) continue
    const summary = ruleSummary(rule)
    const unit = rule.kind === 'clock' ? clockUnit(rule) : summary.unit
    townRules[rule.key] = {
      label: summary.label,
      policy: policyText(rule),
      settable:
        rule.overridePolicy.policy !== 'fixed' &&
        rule.overridePolicy.policy !== 'locally_prohibited',
      ...(scopedKeys.has(rule.key) ? { scopedByType: true } : {}),
      unit,
      ...townRuleRange(rule, unit),
      citation: summary.citation,
    }
  }
  return {
    packRules: distinctRuleLabels(pack.rules),
    classifications: pack.classifications.map((c) => ({
      key: c.key,
      label: c.label,
      mandatoryRuleKeys: c.mandatoryRuleKeys,
      boardKind: c.boardKind ?? null,
      directIssueSwitch: directIssueSwitchFor(pack, c.key),
    })),
    mergeFields: [...MERGE_FIELDS],
    localOptions: localOptionEditorModel(activePack().manifest.localOptions),
    ruleGroups: {
      building: packRoles().ruleGroups.building,
      board: packRoles().ruleGroups.board,
    },
    boards,
    agencies: editorAgencies(),
    reviewers,
    townRules,
    filingLeadPackDays: packRoles().rules.filingLead === null ? null : filingLeadRule().packDays,
    projectionSupported: supportsProjection(primaryAbutterParams()),
    ...(townBuffer === undefined ? {} : { townBuffer }),
  }
}
