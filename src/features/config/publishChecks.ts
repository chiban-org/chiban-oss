import type { Tx } from '@/db/client'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { BoardSettingsBody } from '@/features/boards/boardSettings'
import { checkBoardSettings } from '@/features/boards/boardSettingsChecks'
import { activeBoards } from '@/features/boards/townBoards'
import { scopedSettingKeys } from '@/features/clocks/scopedKeys'
import type {
  ConfigIssue,
  ConfigKind,
  LocalCodeAmendmentBody,
  TownRuleSettingBody,
} from '@/features/config/kinds'
import { typesUnfitForFacts } from '@/features/config/localOptionsFit'
import {
  checkAmendmentPlaceholders,
  checkFormPlaceholders,
} from '@/features/config/placeholderChecks'
import { type ConfigVersionRow, getPublished } from '@/features/config/store'
import { townRuleValueIssue } from '@/features/config/townRuleBounds'
import { exprFieldRefs, type FeeScheduleBody } from '@/features/fees/feeSchema'
import type { FormBody } from '@/features/forms/formSchema'
import { type ChecklistBody, isFinalChecklist } from '@/features/inspections/checklistSchema'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { localOptionIssues } from '@/features/localOptions/checks'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { getLocalOptions } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import { checkTownValue } from '@/features/packs/overridePolicy'
import { activePack } from '@/features/packs/registry'
import type { PackRule, ProceedingClassification } from '@/features/packs/schema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { orderIssues } from '@/features/slots/ordering'
import type { AuthoritySlotsBody, OrderingSlotsBody } from '@/features/slots/slotSettings'
import { authorityIssues } from '@/features/slots/townIssues'
import { checkTemplate, unknownTemplateFields } from '@/features/templates/templateChecks'
import type { TemplateBody } from '@/features/templates/templateSchema'
import { checkTownProfile } from '@/features/town/profileChecks'
import type { TownProfileBody } from '@/features/town/profileSchema'
import { switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'
import { validateWorkflow, type WorkflowIssue } from '@/features/workflow/validateWorkflow'

export type PublishError =
  | 'forbidden'
  | 'not_draft'
  | { invalid: ConfigIssue[] }
  | { missingClassification: true }
  | { missingBindings: string[] }
  | { unknownBindings: string[] }
  | { missingReferences: string[] }
  | { policyViolations: { ruleKey: string; error: string }[] }
  | { unknownMergeFields: string[] }
  | { disallowedMergeFields: string[] }
  | { missingLockedBlocks: string[] }
  | { unknownBlocks: string[] }
  | { missingRequired: string[] }
  | { unknownFieldRefs: string[] }
  | { finalChecklistCount: number }
  | { workflowIssues: WorkflowIssue[]; lifecycle?: Lifecycle }

const NUMERIC_TYPES = new Set(['integer', 'decimal', 'money'])

function checkTownRule(body: TownRuleSettingBody, key: string): PublishError | null {
  const rule = loadPack().rules.find((r) => r.key === body.ruleKey)
  if (rule === undefined) {
    return { invalid: [{ path: 'ruleKey', message: `unknown rule ${body.ruleKey}` }] }
  }
  if (key !== body.ruleKey) {
    return { invalid: [{ path: 'ruleKey', message: 'the configuration key must be the rule key' }] }
  }
  const valueIssue = townRuleValueIssue(rule, body.value)
  if (valueIssue !== null) return { invalid: [{ path: 'value', message: valueIssue }] }
  const typeIssue = typeValueIssue(rule, body)
  if (typeIssue !== null) return { invalid: [typeIssue] }
  const checked = checkTownValue(rule, {
    value: body.value,
    adoptingAuthority: body.adoptingAuthority,
    adoptedOn: body.adoptedOn,
  })
  if (!checked.ok) return { policyViolations: [{ ruleKey: body.ruleKey, error: checked.error }] }
  for (const value of Object.values(body.byApplicationType ?? {})) {
    const typeChecked = checkTownValue(rule, {
      value,
      adoptingAuthority: body.adoptingAuthority,
      adoptedOn: body.adoptedOn,
    })
    if (!typeChecked.ok) {
      return { policyViolations: [{ ruleKey: body.ruleKey, error: typeChecked.error }] }
    }
  }
  return null
}

function typeValueIssue(rule: PackRule, body: TownRuleSettingBody): ConfigIssue | null {
  const byType = Object.entries(body.byApplicationType ?? {})
  if (byType.length === 0) return null
  const pack = loadPack()
  if (
    !scopedSettingKeys(
      pack,
      pack.rules.map((r) => r.key),
    ).includes(rule.key)
  ) {
    return {
      path: 'byApplicationType',
      message: 'No rule uses a different value for each application type.',
    }
  }
  for (const [, value] of byType) {
    const issue = townRuleValueIssue(rule, value)
    if (issue !== null) return { path: 'byApplicationType', message: issue }
  }
  return null
}

async function checkWorkflow(
  tx: Tx,
  body: ApplicationTypeBody,
  classification: ProceedingClassification,
  signal: AbortSignal,
): Promise<PublishError | null> {
  const pack = loadPack()
  const lifecycle = lifecycleForClassification(
    pack,
    classification.key,
    (await getLocalOptions(tx, signal)).facts,
  )
  const workflowIssues = validateWorkflow(
    body.workflow,
    classification,
    lifecycle,
    switchDefaultsOf(pack),
  )
  if (workflowIssues.length === 0) return null
  return lifecycle === null ? { workflowIssues } : { workflowIssues, lifecycle }
}

export async function checkApplicationType(
  tx: Tx,
  body: ApplicationTypeBody,
  signal: AbortSignal,
): Promise<PublishError | null> {
  const pack = loadPack()
  const classification = pack.classifications.find((c) => c.key === body.classification)
  if (classification === undefined) return { missingClassification: true }
  const workflowRefused = await checkWorkflow(tx, body, classification, signal)
  if (workflowRefused !== null) return workflowRefused
  const known = new Set(pack.rules.map((r) => r.key))
  const unknownBindings = body.bindings.filter((b) => !known.has(b))
  if (unknownBindings.length > 0) return { unknownBindings }
  const missingBindings = classification.mandatoryRuleKeys.filter((k) => !body.bindings.includes(k))
  if (missingBindings.length > 0) return { missingBindings }
  const form = await getPublished(tx, 'form', body.formKey, signal)
  const fee = await getPublished(tx, 'fee_schedule', body.feeScheduleKey, signal)
  const conditions = await getPublished(tx, 'condition_library', body.conditionLibraryKey, signal)
  const checklists: (ConfigVersionRow | null)[] = []
  for (const k of body.checklistKeys) {
    checklists.push(await getPublished(tx, 'inspection_checklist', k, signal))
  }
  const templates: (ConfigVersionRow | null)[] = []
  for (const k of body.templateKeys) templates.push(await getPublished(tx, 'template', k, signal))
  const missingReferences = [
    ...(form === null ? [`form:${body.formKey}`] : []),
    ...(fee === null ? [`fee_schedule:${body.feeScheduleKey}`] : []),
    ...(conditions === null ? [`condition_library:${body.conditionLibraryKey}`] : []),
    ...body.checklistKeys
      .filter((_, i) => checklists[i] === null)
      .map((k) => `inspection_checklist:${k}`),
    ...body.templateKeys.filter((_, i) => templates[i] === null).map((k) => `template:${k}`),
  ]
  if (missingReferences.length > 0) return { missingReferences }
  if (body.checklistKeys.length > 0) {
    const finalChecklistCount = checklists.filter((c) =>
      isFinalChecklist(c?.body as ChecklistBody),
    ).length
    if (finalChecklistCount !== 1) return { finalChecklistCount }
  }
  const formBody = form?.body as FormBody
  const numeric = new Set(
    formBody.fields.filter((f) => NUMERIC_TYPES.has(f.type)).map((f) => f.key),
  )
  const refs = (fee?.body as FeeScheduleBody).lines.flatMap((l) => exprFieldRefs(l.expr))
  const unknownFieldRefs = [...new Set(refs.filter((r) => !numeric.has(r)))]
  if (unknownFieldRefs.length > 0) return { unknownFieldRefs }
  const merge = templates.flatMap((t) => unknownTemplateFields(t?.body as TemplateBody))
  if (merge.length > 0) return { unknownMergeFields: [...new Set(merge)] }
  return null
}

function placeholderError(issues: ConfigIssue[]): PublishError | null {
  return issues.length === 0 ? null : { invalid: issues }
}

export async function runPublishChecks(
  tx: Tx,
  kind: ConfigKind,
  key: string,
  body: unknown,
  signal: AbortSignal,
): Promise<PublishError | null> {
  if (kind === 'application_type') {
    return await checkApplicationType(tx, body as ApplicationTypeBody, signal)
  }
  if (kind === 'template') return checkTemplate(body as TemplateBody)
  if (kind === 'form') return placeholderError(checkFormPlaceholders(body as FormBody))
  if (kind === 'local_code_amendment') {
    return placeholderError(checkAmendmentPlaceholders(body as LocalCodeAmendmentBody))
  }
  if (kind === 'town_rule_setting') return checkTownRule(body as TownRuleSettingBody, key)
  if (kind === 'board_settings')
    return checkBoardSettings(body as BoardSettingsBody, await activeBoards(tx))
  if (kind === 'local_options') {
    const options = body as LocalOptionsBody
    const issues = localOptionIssues(options, activePack().manifest.localOptions)
    return placeholderError(
      issues.length > 0 ? issues : await typesUnfitForFacts(tx, options.facts, signal),
    )
  }
  if (kind === 'town_profile') return checkTownProfile(body as TownProfileBody)
  if (kind === 'authority_slots') {
    return placeholderError(await authorityIssues(tx, body as AuthoritySlotsBody))
  }
  if (kind === 'ordering_slots') return placeholderError(orderIssues(body as OrderingSlotsBody))
  return null
}
