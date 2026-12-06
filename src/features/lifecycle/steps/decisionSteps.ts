import { z } from 'zod'
import { bodyVoteDerive, bodyVoteProblem } from './bodyVoteChecks'
import {
  civilDateField,
  countField,
  countSchema,
  dateField,
  NO_REFS,
  noteField,
  noteSchema,
  outcomeField,
  textField,
  uuidSchema,
} from './fields'
import { STEP_PARAMS, type StepAction, stepOutcomes } from './params'
import type { StepTypeDef } from './types'
import {
  basisShape,
  bodySizeShape,
  derivedShape,
  extraShape,
  venueShape,
  voteExtraFields,
} from './voteShapes'

function outcomeEnum(params: StepAction) {
  return z.enum((stepOutcomes(params) ?? []) as [string, ...string[]])
}

function longText(key: string, label: string, required: boolean) {
  return { key, label, type: 'textarea' as const, required }
}

function countShape(params: StepAction) {
  return params.uncounted === true
    ? {}
    : {
        votes_for: countSchema,
        votes_against: countSchema,
        votes_abstain: countSchema,
        votes_recused: countSchema,
      }
}

function countFields(params: StepAction) {
  return params.uncounted === true
    ? []
    : [
        countField('votes_for', 'Votes for'),
        countField('votes_against', 'Votes against'),
        countField('votes_abstain', 'Abstentions'),
        countField('votes_recused', 'Recusals'),
      ]
}

export const BODY_VOTE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.body_vote,
  payloadSchema: (params) =>
    z.strictObject({
      outcome: outcomeEnum(params),
      voted_on: civilDateField,
      motion: z.string().trim().min(1),
      ...countShape(params),
      ...(params.findings === true
        ? {
            findings: params.thresholds === undefined ? noteSchema : z.string().trim().optional(),
          }
        : {}),
      ...(params.conditions === true ? { conditions: noteSchema.optional() } : {}),
      ...venueShape(params),
      ...bodySizeShape(params),
      ...basisShape(params),
      ...derivedShape(params),
      ...extraShape(params),
    }),
  outcomes: stepOutcomes,
  capability: 'board.record',
  fields: (params) => [
    outcomeField(stepOutcomes(params) ?? []),
    dateField('voted_on', 'Date of vote'),
    textField('motion', 'Motion', true),
    ...countFields(params),
    ...(params.findings === true
      ? [longText('findings', 'Findings', params.thresholds === undefined)]
      : []),
    ...(params.conditions === true ? [longText('conditions', 'Conditions', false)] : []),
    ...voteExtraFields(params),
  ],
  dateKey: 'voted_on',
  derive: bodyVoteDerive,
  problem: bodyVoteProblem,
  refs: (payload) => ({
    ...NO_REFS,
    hearingIds: typeof payload.hearing_id === 'string' ? [payload.hearing_id] : [],
    legislativeHearingIds:
      typeof payload.legislative_hearing_id === 'string' ? [payload.legislative_hearing_id] : [],
  }),
}

export const COURT_RULING: StepTypeDef = {
  paramsSchema: STEP_PARAMS.court_ruling,
  payloadSchema: (params) =>
    z.strictObject({
      outcome: outcomeEnum(params),
      ruled_on: civilDateField,
      court: z.string().trim().min(1),
      docket: z.string().trim().min(1).optional(),
    }),
  outcomes: stepOutcomes,
  capability: 'enforcement.record_service',
  fields: (params) => [
    outcomeField(stepOutcomes(params) ?? []),
    dateField('ruled_on', 'Date of ruling'),
    textField('court', 'Court', true),
    textField('docket', 'Docket number', false),
  ],
  dateKey: 'ruled_on',
  refs: () => NO_REFS,
}

export const INSPECTION_RESULT: StepTypeDef = {
  paramsSchema: STEP_PARAMS.inspection_result,
  payloadSchema: (params) =>
    z.strictObject({
      outcome: outcomeEnum(params),
      inspected_on: civilDateField,
      inspection_id: uuidSchema.optional(),
      note: noteSchema.optional(),
    }),
  outcomes: stepOutcomes,
  capability: 'inspection.record',
  fields: (params) => [
    outcomeField(stepOutcomes(params) ?? []),
    dateField('inspected_on', 'Date inspected'),
    noteField(),
  ],
  dateKey: 'inspected_on',
  refs: () => NO_REFS,
}
