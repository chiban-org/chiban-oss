import { z } from 'zod'
import type { FormField } from '@/features/forms/formSchema'
import {
  choiceField,
  civilDateField,
  dateField,
  NO_REFS,
  noteField,
  noteSchema,
  outcomeField,
  textField,
  uuidSchema,
} from './fields'
import { STEP_PARAMS, type StepAction, stepOutcomes } from './params'
import type { StepRefs, StepTypeDef } from './types'
import { extraShape } from './voteShapes'

export const REVIEW_REQUESTERS = ['aggrieved_person', 'legislative_body'] as const
export const REVIEW_REQUEST_STATUSES = ['pending', 'certified', 'refused'] as const

export const STAFF_ACTION: StepTypeDef = {
  paramsSchema: STEP_PARAMS.staff_action,
  payloadSchema(params: StepAction) {
    const outcomes = stepOutcomes(params)
    return z.strictObject({
      acted_on: civilDateField,
      ...(outcomes === null ? {} : { outcome: z.enum(outcomes as [string, ...string[]]) }),
      note: noteSchema.optional(),
      ...extraShape(params),
    })
  },
  outcomes: stepOutcomes,
  capability: 'application.manage',
  fields(params) {
    const outcomes = stepOutcomes(params)
    return [
      dateField('acted_on', 'Date of action'),
      ...(outcomes === null ? [] : [outcomeField(outcomes)]),
      noteField(),
      ...((params.extraFields as FormField[] | undefined) ?? []),
    ]
  },
  dateKey: 'acted_on',
  refs: () => NO_REFS,
}

export const COMPLETENESS: StepTypeDef = {
  paramsSchema: STEP_PARAMS.completeness,
  payloadSchema: () =>
    z.strictObject({ completed_on: civilDateField, note: noteSchema.optional() }),
  outcomes: () => null,
  capability: 'board.record',
  fields: () => [dateField('completed_on', 'Date found complete'), noteField()],
  dateKey: 'completed_on',
  refs: () => NO_REFS,
}

function allowedStatuses(params: StepAction): [string, ...string[]] {
  const listed = params.statuses
  return Array.isArray(listed) && listed.length > 0
    ? (listed as [string, ...string[]])
    : [...REVIEW_REQUEST_STATUSES]
}

export const REVIEW_REQUEST: StepTypeDef = {
  paramsSchema: STEP_PARAMS.review_request,
  payloadSchema: (params) =>
    z
      .strictObject({
        requested_on: civilDateField,
        requested_by: z.enum(REVIEW_REQUESTERS),
        requester_name: z.string().trim().min(1),
        status: z.enum(allowedStatuses(params)),
        document_id: uuidSchema.optional(),
        note: noteSchema.optional(),
        decided_on: civilDateField.optional(),
      })
      .refine((payload) => payload.decided_on === undefined || payload.status === 'certified', {
        path: ['decided_on'],
        message: 'A decision date goes with a certified request only.',
      }),
  outcomes: () => null,
  capability: 'board.record',
  unorderedAfter: ['transmittal'],
  fields: (params) => [
    dateField('requested_on', 'Date requested'),
    choiceField('requested_by', 'Requested by', REVIEW_REQUESTERS),
    textField('requester_name', 'Name of requester', true),
    choiceField('status', 'Status', allowedStatuses(params)),
    noteField(),
  ],
  dateKey: 'requested_on',
  refs: (payload): StepRefs => ({
    ...NO_REFS,
    documentIds: typeof payload.document_id === 'string' ? [payload.document_id] : [],
  }),
  publicMayRecord: (payload) => payload.status === 'pending',
}
