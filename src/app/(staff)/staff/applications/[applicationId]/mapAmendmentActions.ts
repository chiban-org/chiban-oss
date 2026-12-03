'use server'

import { z } from 'zod'
import { parseConditions, parseVotes } from '@/features/decisions/formParsing'
import {
  checkbox,
  choice,
  civilDate,
  inputField,
  optionalText,
  recordId,
  requiredText,
} from '@/features/input/schemas'
import { PLAN_FINDINGS } from '@/features/mapAmendments/recommendationTypes'
import {
  recordForwardWithoutRecommendation,
  recordRecommendation,
} from '@/features/mapAmendments/recordRecommendation'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { err, ok } from '@/types/result'
import { optionalRecordId } from '../../boards/formFields'
import { applicationIdField } from './actionInput'
import { mapAmendmentRefusal } from './mapAmendmentCopy'

const VOTES_COPY = 'Enter one vote per line, like "Pat Rowe: for".'

const RECOMMENDATION_FORM = z.object({
  applicationId: applicationIdField(),
  result: choice('a recommendation', [
    'approve',
    'approve_with_conditions',
    'disapprove',
    'tie',
  ] as const),
  hearingId: recordId('the hearing'),
  meetingId: optionalRecordId('the meeting'),
  votedOn: civilDate('the date of the vote'),
  votes: inputField((raw) => {
    const parsed = parseVotes(typeof raw === 'string' ? raw : '')
    return parsed === null ? err(VOTES_COPY) : ok(parsed)
  }),
  conditions: optionalText('the conditions', { max: 10000 }).transform((v) =>
    parseConditions(v ?? ''),
  ),
  findings: optionalText('the findings', { max: 10000 }),
  planFinding: choice('a finding on the plan', ['', ...PLAN_FINDINGS] as const),
  evidenceSummary: optionalText('the summary of the evidence', { max: 10000 }),
})

export async function recordRecommendationAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RECOMMENDATION_FORM, async ({ db, actor, signal }, input) => {
    const { meetingId, planFinding, findings, evidenceSummary, ...rest } = input
    const recorded = await recordRecommendation(
      db,
      actor,
      {
        ...rest,
        ...(meetingId === null ? {} : { meetingId }),
        planFinding: planFinding === '' ? null : planFinding,
        findings: findings ?? '',
        evidenceSummary: evidenceSummary ?? '',
      },
      signal,
    )
    if (recorded.ok) return { ok: true, message: 'Commission recommendation recorded.' }
    if (recorded.error === 'future_date') {
      return refuseField('votedOn', 'Enter a date that is today or earlier.')
    }
    return { ok: false, error: mapAmendmentRefusal(recorded.error) }
  })
}

const FORWARD_FORM = z.object({ applicationId: applicationIdField() })

export async function forwardWithoutRecommendationAction(
  formData: FormData,
): Promise<ActionResult> {
  return await runStaffForm(formData, FORWARD_FORM, async ({ db, actor, signal }, input) => {
    const forwarded = await recordForwardWithoutRecommendation(db, actor, input, signal)
    if (forwarded.ok) {
      return { ok: true, message: 'The case went forward to the legislative body.' }
    }
    return { ok: false, error: mapAmendmentRefusal(forwarded.error) }
  })
}

const LOCATION_FORM = z.object({
  applicationId: applicationIdField(),
  geographicDescription: optionalText('the geographic description', { max: 500 }),
  crossStreets: requiredText('the cross streets', { max: 300 }),
  atIntersection: checkbox(),
})

export async function recordPropertyLocationAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, LOCATION_FORM, async ({ db, actor, signal }, input) => {
    const recorded = await recordPropertyLocation(db, actor, input, signal)
    if (recorded.ok) return { ok: true, message: 'Property location recorded for the notices.' }
    if (recorded.error === 'cross_streets_required') {
      return refuseField('crossStreets', 'Enter the cross streets.')
    }
    return { ok: false, error: mapAmendmentRefusal(recorded.error) }
  })
}
