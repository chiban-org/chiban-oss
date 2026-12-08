import { z } from 'zod'
import { participantLines } from '@/features/lifecycle/facts/vocabulary/participantLines'
import { latestMoveId, writeParticipants } from '@/features/lifecycle/facts/vocabulary/participants'
import { civilDateField, dateField, NO_REFS } from '@/features/lifecycle/steps/fields'
import type { StepTypeDef } from '@/features/lifecycle/steps/types'
import type { CivilDate } from '@/types/civilDate'
import { STEP_PARAMS } from './keys'

interface CommentPeriod {
  opened_on: string
  closes_on: string
  comments?: string
}

export function commentPeriodProblem(payload: CommentPeriod): string | null {
  if (payload.closes_on < payload.opened_on) return 'comment_period_reversed'
  const parsed = participantLines(payload.comments)
  if (!parsed.ok || parsed.value.some((line) => line.on === null)) return 'participant_line_invalid'
  const outside = parsed.value.some(
    (line) => line.on !== null && (line.on < payload.opened_on || line.on > payload.closes_on),
  )
  return outside ? 'comment_outside_period' : null
}

export const COMMENT_PERIOD: StepTypeDef = {
  paramsSchema: STEP_PARAMS.comment_period,
  payloadSchema: () =>
    z.strictObject({
      opened_on: civilDateField,
      closes_on: civilDateField,
      comments: z.string().trim().min(1).optional(),
    }),
  outcomes: () => null,
  capability: 'application.manage',
  fields: () => [
    dateField('opened_on', 'Date the period opened'),
    dateField('closes_on', 'Date the period closed'),
    { key: 'comments', label: 'Comments', type: 'textarea', required: false },
  ],
  dateKey: 'closes_on',
  refs: () => NO_REFS,
  problem: (_tx, _ctx, payload) =>
    Promise.resolve(commentPeriodProblem(payload as unknown as CommentPeriod)),
  async afterWrite(tx, ctx, payload) {
    const period = payload as unknown as CommentPeriod
    const parsed = participantLines(period.comments)
    if (!parsed.ok || parsed.value.length === 0) return
    await writeParticipants(tx, ctx.case, parsed.value, {
      source: 'comment_period',
      transitionId: await latestMoveId(tx, ctx.case, ctx.transition.key),
      on: period.closes_on as CivilDate,
    })
  },
}
