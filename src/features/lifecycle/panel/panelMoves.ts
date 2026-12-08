import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { dueOf } from '@/features/clocks/clockDue'
import type { FormField } from '@/features/forms/formSchema'
import { type BlockedMove, blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import type { AvailableMove } from '@/features/lifecycle/runner/types'
import { outcomeLabel } from '@/features/lifecycle/steps/fields'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { slotChoicesFor } from '@/features/slots/slotChoices'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'
import { withElectionOptions } from './electionFields'
import { decidersFor, type PanelDecider } from './moveDeciders'
import { type PanelForm, panelFormOf } from './moveOwners'
import { onRecordMoves } from './onRecordMoves'
import { loadPanelChoices, type PanelChoice, type PanelChoices } from './panelChoices'

export type PanelValue = string | number | boolean

export type { PanelForm } from './moveOwners'

export interface PanelMove {
  transitionKey: string
  form: PanelForm
  label: string
  dateKey: string
  outcomes: { key: string; label: string }[]
  fields: FormField[]
  defaults: Record<string, PanelValue>
  earliestOn: CivilDate | null
  latestOn: CivilDate
  hints: string[]
  deciders: PanelDecider[]
  ownedBy?: string
}

export interface PanelMoveWorld {
  app: ApplicationContext | null
  today: CivilDate
  legislativeBoardName: string | null
  boardKind: string | null
}

const NO_HEARING_HINT = 'Record the hearing as held before recording this vote.'
const CONSENT_DOCUMENT_FIELD = 'consent_document_'
const DOCUMENT_STEPS: readonly string[] = [
  'protest_petition',
  'offer',
  'offer_response',
  'referral',
  'referral_reply',
  'performance_guarantee',
]

function selectOf(field: FormField, choices: readonly PanelChoice[], required: boolean): FormField {
  return { ...field, type: 'select', required, options: [...choices] }
}

function vocabularySelectOf(
  stepType: string,
  f: FormField,
  choices: PanelChoices,
): FormField | null {
  if (stepType === 'owner_consent' && f.key === 'parcel_id') {
    return selectOf(f, choices.caseParcels, true)
  }
  if (stepType === 'owner_consent' && f.key === 'document_id') {
    return selectOf(f, choices.caseDocuments, false)
  }
  if (DOCUMENT_STEPS.includes(stepType) && f.key === 'document_id') {
    return selectOf(f, choices.caseDocuments, f.required)
  }
  if (stepType === 'area_election' && f.key === 'area') {
    return selectOf(f, choices.electableAreas, true)
  }
  return null
}

function substitutesParty(t: LifecycleTransition): boolean {
  return t.effects?.some((e) => e.type === 'substitute_party') ?? false
}

function fieldsOf(move: AvailableMove, t: LifecycleTransition, choices: PanelChoices): FormField[] {
  const shaped = move.fields.map((f) => {
    if (f.key === 'outcome' && f.options !== undefined) {
      return {
        ...f,
        options: f.options.map((o) => ({
          value: o.value,
          label: t.outcomeLabels?.[o.value] ?? o.label,
        })),
      }
    }
    if (f.key === 'hearing_id') return selectOf(f, choices.heldHearings, true)
    if (f.key.startsWith(CONSENT_DOCUMENT_FIELD)) return selectOf(f, choices.caseDocuments, false)
    const owned = vocabularySelectOf(move.stepType, f, choices)
    if (owned !== null) return owned
    if (f.key === 'document_id' && substitutesParty(t)) {
      return selectOf(f, choices.caseDocuments, f.required)
    }
    if (f.key === 'legislative_hearing_id') {
      return selectOf(f, choices.heldLegislativeHearings, false)
    }
    return f
  })
  const hasHearing = shaped.some((f) => f.key === 'hearing_id')
  const meeting: FormField[] = hasHearing
    ? [
        {
          key: 'meeting_id',
          label: 'Meeting of the vote',
          type: 'select',
          required: false,
          options: choices.meetings,
        },
      ]
    : []
  return [...shaped, ...meeting]
}

async function lapsedDue(db: DbOrTx, ref: CaseRef, t: LifecycleTransition, today: CivilDate) {
  const named = (t.action.clocks as string[] | undefined) ?? []
  const due = (await clocksForCase(db, ref))
    .filter((c) => named.includes(c.ruleKey) && (c.status === 'running' || c.status === 'overdue'))
    .flatMap((c) => {
      const due = dueOf(c)
      return due === null ? [] : [due]
    })
    .filter((d) => d < today)
    .sort()
  return due[0] ?? null
}

async function defaultsOf(
  db: DbOrTx,
  ref: CaseRef,
  move: AvailableMove,
  t: LifecycleTransition,
  world: PanelMoveWorld,
  choices: PanelChoices,
): Promise<Record<string, PanelValue>> {
  const defaults: Record<string, PanelValue> = { [move.dateKey]: move.latestOn }
  if (move.stepType === 'record_lapse') {
    const due = await lapsedDue(db, ref, t, world.today)
    if (due !== null) defaults.lapsed_on = due
  }
  if (move.stepType === 'transmittal' && world.legislativeBoardName !== null) {
    defaults.recipient = world.legislativeBoardName
  }
  if (move.stepType === 'review_request') defaults.status = 'certified'
  const hearing = choices.heldHearings.at(-1)
  if (hearing !== undefined && move.fields.some((f) => f.key === 'hearing_id')) {
    defaults.hearing_id = hearing.value
  }
  return defaults
}

async function lateHint(db: DbOrTx, ref: CaseRef, t: LifecycleTransition): Promise<string[]> {
  if (t.lateEntry !== true) return []
  const replaced = t.effects?.find((e) => e.type === 'supersede')?.transitions as
    | string[]
    | undefined
  const fired = await firedMoveOf(db, ref)
  if (fired === null || !(replaced ?? []).includes(fired.transitionKey)) return []
  return [
    `This replaces the outcome that became final by operation of law on ${formatCivilDate(fired.effectiveOn)}.`,
  ]
}

function panelFormFor(t: LifecycleTransition, world: PanelMoveWorld): PanelForm {
  return world.app === null ? 'generic' : panelFormOf(t, world.app)
}

async function panelDeciders(
  db: DbOrTx,
  viewer: Actor,
  scope: { ref: CaseRef; world: PanelMoveWorld },
  t: LifecycleTransition,
  signal: AbortSignal,
): Promise<PanelDecider[]> {
  if (viewer.kind !== 'staff') return []
  const { ref, world } = scope
  if (world.app === null) return await slotChoicesFor(db, ref, t, null)
  return await decidersFor(db, world.app, t, null, signal)
}

function ownedCopy(ref: CaseRef, t: LifecycleTransition): { ownedBy?: string } {
  if (ref.kind === 'application') return {}
  const copy = CASE_KIND_HOOKS[ref.kind]?.ownedMoveCopy?.(t) ?? null
  return copy === null ? {} : { ownedBy: copy }
}

function staffRecords(t: LifecycleTransition): boolean {
  return t.actors.some((a) => a !== 'applicant')
}

export async function loadPanelMoves(
  db: DbOrTx,
  ref: CaseRef,
  viewer: Actor,
  signal: AbortSignal,
  now: Date,
  world: PanelMoveWorld,
): Promise<PanelMove[]> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return []
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const blocked = new Map<string, BlockedMove>(
    (await blockedMoves(db, ref, viewer, signal, now)).map((b) => [b.transitionKey, b]),
  )
  const choices = await loadPanelChoices(db, ref, world.boardKind, {
    on: world.today,
    signal,
    stepTypes: new Set(lifecycle.transitions.map((t) => t.action.type)),
  })
  const out: PanelMove[] = []
  const listed = [
    ...(await availableMoves(db, ref, viewer, signal, now)),
    ...(await onRecordMoves(db, ref, viewer, { signal, now })),
  ]
  for (const move of listed) {
    const t = lifecycle.transitions.find((x) => x.key === move.transitionKey)
    if (t === undefined || (viewer.kind === 'staff' && !staffRecords(t))) continue
    if (blocked.get(t.key)?.settingOff === true) continue
    const electing = { db, ref, on: world.today, signal }
    const fields = await withElectionOptions(electing, move, fieldsOf(move, t, choices))
    const needsHearing =
      fields.some((f) => f.key === 'hearing_id') && choices.heldHearings.length === 0
    out.push({
      transitionKey: t.key,
      form: panelFormFor(t, world),
      label: t.label,
      dateKey: move.dateKey,
      outcomes: (move.outcomes ?? []).map((key) => ({
        key,
        label: t.outcomeLabels?.[key] ?? outcomeLabel(key),
      })),
      fields,
      defaults: await defaultsOf(db, ref, move, t, world, choices),
      earliestOn: move.earliestOn,
      latestOn: move.latestOn,
      deciders: await panelDeciders(db, viewer, { ref, world }, t, signal),
      hints: [
        ...(blocked.get(t.key)?.reasons ?? []),
        ...(needsHearing ? [NO_HEARING_HINT] : []),
        ...(await lateHint(db, ref, t)),
      ],
      ...ownedCopy(ref, t),
    })
  }
  return out
}
