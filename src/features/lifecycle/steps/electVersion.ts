import { z } from 'zod'
import type { Tx } from '@/db/client'
import type { FormField } from '@/features/forms/formSchema'
import type { SettingKind } from '@/features/packs/schema/vesting'
import { classifyChoice, electionProblem } from '@/features/vesting/electionChoices'
import { recomputeUnpaidFees } from '@/features/vesting/electionRecompute'
import { choicesOf, type ElectionChoice, ElectionChoiceSchema } from '@/features/vesting/elections'
import { civilDateField, dateField, NO_REFS, outcomeLabel, uuidSchema } from './fields'
import { STEP_PARAMS, type StepAction } from './params'
import type { StepCtx, StepTypeDef } from './types'

export const choiceFieldKey = (kind: SettingKind): string => `choice_${kind}`

function settingsOf(params: StepAction): SettingKind[] {
  return (params.settings as SettingKind[] | undefined) ?? []
}

function formChoices(params: StepAction, payload: Record<string, unknown>) {
  return settingsOf(params).flatMap((kind) => {
    const id = payload[choiceFieldKey(kind)]
    return typeof id === 'string' ? [{ kind, id }] : []
  })
}

function choiceField(kind: SettingKind): FormField {
  return {
    key: choiceFieldKey(kind),
    label: `${outcomeLabel(kind)} to use`,
    type: 'select',
    required: false,
    options: [],
  }
}

async function electedChoices(
  tx: Tx,
  ctx: StepCtx,
  payload: Record<string, unknown>,
): Promise<ElectionChoice[]> {
  if (payload.choices !== undefined) return choicesOf(payload)
  const e = { db: tx, ref: ctx.case, on: ctx.effectiveOn, signal: ctx.signal }
  const params = ctx.transition.action as StepAction
  const out: ElectionChoice[] = []
  for (const { kind, id } of formChoices(params, payload)) {
    out.push(await classifyChoice(e, kind, id))
  }
  return out
}

export const ELECT_VERSION: StepTypeDef = {
  paramsSchema: STEP_PARAMS.elect_version,
  payloadSchema: (params) =>
    z
      .strictObject({
        elected_on: civilDateField,
        choices: z.array(ElectionChoiceSchema).min(1).optional(),
        ...Object.fromEntries(
          settingsOf(params).map((kind) => [choiceFieldKey(kind), uuidSchema.optional()]),
        ),
      })
      .refine((p) => p.choices !== undefined || formChoices(params, p).length > 0, {
        path: ['choices'],
        message: 'Choose a version for at least one setting.',
      }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: (params) => [
    dateField('elected_on', 'Date of the election'),
    ...settingsOf(params).map(choiceField),
  ],
  dateKey: 'elected_on',
  refs: () => NO_REFS,
  async problem(tx, ctx, payload) {
    const settings = settingsOf(ctx.transition.action)
    const choices = await electedChoices(tx, ctx, payload)
    const e = { db: tx, ref: ctx.case, on: ctx.effectiveOn, signal: ctx.signal }
    return await electionProblem(e, { settings, choices })
  },
  async derive(tx, ctx, payload) {
    return { elected_on: payload.elected_on, choices: await electedChoices(tx, ctx, payload) }
  },
  async afterWrite(tx, ctx, payload) {
    const recompute = (ctx.transition.action as StepAction).recompute as string[] | undefined
    const electsFees = choicesOf(payload).some((c) => c.setting_kind === 'fee_schedule')
    if (recompute?.includes('fee_schedule') !== true || !electsFees) return
    await recomputeUnpaidFees(tx, ctx.case, ctx.effectiveOn, ctx.signal)
  },
}
