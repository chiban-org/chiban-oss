import { randomUUID } from 'node:crypto'
import type { Db, Tx } from '@/db/client'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { getVersion } from '@/features/config/store'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { evaluateGates } from '@/features/gates/evaluateGates'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { getLocalOptions } from '@/features/localOptions/settings'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { NOTICE_CHANNEL_LABELS } from '@/features/notices/channels'
import { planRequirement } from '@/features/notices/requirementPlan'
import { requirementsFor } from '@/features/notices/requirementsFor'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'
import { clocksFor, type Dates } from '@/features/workflow/previewClocks'
import { previewPath } from '@/features/workflow/previewPath'
import { validateWorkflow, type WorkflowIssue } from '@/features/workflow/validateWorkflow'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface WorkflowPreviewStep {
  state: string
  substeps: { key: string; label: string }[]
  gates: { key: string; label: string; kind: string; outcome: string }[]
  clocks: { ruleKey: string; label: string; due: CivilDate; consequence: string }[]
  notices: { requirementKey: string; label: string; channel: string; due: CivilDate }[]
}

export interface WorkflowPreview {
  steps: WorkflowPreviewStep[]
  issues: WorkflowIssue[]
}

export interface PreviewInput {
  versionId: string
  sampleApplicationId?: string
  sampleFacts?: ProjectFacts
  sampleDates: { received: CivilDate; accepted?: CivilDate; meeting?: CivilDate }
}

const BASE_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

class Rollback extends Error {
  constructor(readonly preview: WorkflowPreview) {
    super('preview rollback')
  }
}

function noticesFor(
  body: ApplicationTypeBody,
  facts: ProjectFacts,
  dates: Dates,
  calendar: TownCalendar,
) {
  const classification = loadPack().classifications.find((c) => c.key === body.classification)
  const meeting = dates.meeting
  if (classification === undefined || meeting === undefined) return []
  const flags = facts.determinations ?? {}
  const options = facts.localOptions ?? {}
  return requirementsFor(classification, flags, 'before_hearing', options).flatMap((rule) => {
    const plan = planRequirement(rule, {
      hearingDate: meeting,
      calendar,
      flags,
      townLeadDays: {},
      publicChoice: null,
      stage: 'before_hearing',
      options,
    })
    return plan === null
      ? []
      : [
          {
            requirementKey: rule.key,
            label: rule.label,
            channel: NOTICE_CHANNEL_LABELS[plan.channel],
            due: plan.dueOn,
          },
        ]
  })
}

async function sampleContext(
  tx: Tx,
  body: ApplicationTypeBody,
  facts: ProjectFacts,
  input: PreviewInput,
  signal: AbortSignal,
): Promise<ApplicationContext> {
  const loaded =
    input.sampleApplicationId === undefined
      ? null
      : await loadApplicationContext(tx, input.sampleApplicationId, signal)
  if (loaded !== null) return { ...loaded, typeBody: body }
  return {
    id: randomUUID(),
    number: 'PREVIEW',
    projectId: randomUUID(),
    state: PRE_FILING_STATE,
    stateCategory: 'intake',
    substep: null,
    rowVersion: 1,
    lifecycleKey: null,
    lifecycleVersion: null,
    facts,
    values: {},
    typeBody: body,
    pins: {
      applicationType: randomUUID(),
      form: randomUUID(),
      feeSchedule: randomUUID(),
      conditionLibrary: randomUUID(),
      checklists: [],
      templates: [],
    },
    receivedDate: input.sampleDates.received,
    completedDate: input.sampleDates.accepted ?? null,
    decidedOn: null,
    applicability: null,
    issuedOn: null,
    closureReason: null,
    permitRevision: 0,
    permitCorrectedOn: null,
    recordedEntry: null,
    suspended: false,
    hold: null,
  }
}

async function gatesFor(
  tx: Tx,
  app: ApplicationContext,
  category: StateCategory,
  today: CivilDate,
  signal: AbortSignal,
): Promise<WorkflowPreviewStep['gates']> {
  try {
    return await tx.transaction(async (inner) => {
      const results = await evaluateGates(inner, app, category, today, signal)
      return results.map((g) => ({
        key: g.key,
        label: g.label,
        kind: g.kind,
        outcome: g.outcome.status,
      }))
    })
  } catch {
    return []
  }
}

async function buildPreview(
  tx: Tx,
  body: ApplicationTypeBody,
  input: PreviewInput,
  signal: AbortSignal,
): Promise<WorkflowPreview> {
  const sampled = input.sampleFacts ?? BASE_FACTS
  const app = await sampleContext(tx, body, sampled, input, signal)
  const facts: ProjectFacts = { ...sampled, localOptions: optionSnapshotOf(app) }
  const calendar = await loadTownCalendar(tx, signal)
  const clocks = clocksFor(body, facts, input.sampleDates, calendar)
  const notices = noticesFor(body, facts, input.sampleDates, calendar)
  const today = input.sampleDates.accepted ?? input.sampleDates.received
  const pack = loadPack()
  const classification = pack.classifications.find((c) => c.key === body.classification)
  const townFacts = (await getLocalOptions(tx, signal)).facts
  const lifecycle =
    classification === undefined
      ? null
      : lifecycleForClassification(pack, classification.key, townFacts)
  const switchDefaults = switchDefaultsOf(pack)
  const steps: WorkflowPreviewStep[] = []
  const placed = new Set<StateCategory>()
  for (const { key, category } of previewPath(lifecycle, body.workflow, switchDefaults)) {
    const first = category !== null && !placed.has(category)
    if (category !== null) placed.add(category)
    steps.push({
      state: key,
      substeps: body.workflow.substeps
        .filter((s) => s.state === key)
        .map((s) => ({ key: s.key, label: s.label })),
      gates: first ? await gatesFor(tx, app, category, today, signal) : [],
      clocks: first ? (clocks.get(category) ?? []) : [],
      notices: first && category === 'open' ? notices : [],
    })
  }
  return {
    steps,
    issues:
      classification === undefined
        ? []
        : validateWorkflow(body.workflow, classification, lifecycle, switchDefaults),
  }
}

export async function previewWorkflow(
  db: Db,
  actor: Actor,
  input: PreviewInput,
  signal: AbortSignal,
): Promise<Result<WorkflowPreview, 'forbidden' | 'not_draft'>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'config.edit', signal)).ok)
    return err('forbidden')
  const version = await getVersion(db, input.versionId, signal)
  if (version?.kind !== 'application_type' || version.status !== 'draft') return err('not_draft')
  try {
    await db.transaction(async (tx) => {
      throw new Rollback(await buildPreview(tx, version.body as ApplicationTypeBody, input, signal))
    })
  } catch (e) {
    if (e instanceof Rollback) return ok(e.preview)
    throw e
  }
  return err('not_draft')
}
