import { z } from 'zod'
import { participantLines } from '@/features/lifecycle/facts/vocabulary/participantLines'
import type { CivilDate } from '@/types/civilDate'
import { civilDateField, dateField, refsOf, uuidSchema } from './fields'
import type { StepTypeDef } from './types'

export const HEARING_PARAMS = z.strictObject({ type: z.literal('hearing') })

export const HEARING_PAYLOAD_KEYS: readonly string[] = ['hearing_id', 'held_on', 'participants']

export function hearingParticipantsProblem(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const parsed = participantLines(text)
  return parsed.ok && parsed.value.every((line) => line.mode !== null)
    ? null
    : 'participant_line_invalid'
}

export const HEARING: StepTypeDef = {
  paramsSchema: HEARING_PARAMS,
  payloadSchema: () =>
    z.strictObject({
      hearing_id: uuidSchema,
      held_on: civilDateField,
      participants: z.string().trim().min(1).optional(),
    }),
  outcomes: () => null,
  capability: 'board.record',
  fields: () => [
    dateField('held_on', 'Date held'),
    { key: 'participants', label: 'Participants', type: 'textarea', required: false },
  ],
  dateKey: 'held_on',
  refs: (payload) => refsOf(payload, 'hearingIds', 'hearing_id'),
  problem: (_tx, _ctx, payload) =>
    Promise.resolve(hearingParticipantsProblem(payload.participants)),
  async afterWrite(tx, ctx, payload) {
    const parsed = participantLines(
      typeof payload.participants === 'string' ? payload.participants : undefined,
    )
    if (!parsed.ok || parsed.value.length === 0) return
    const { latestMoveId, writeParticipants } = await import(
      '@/features/lifecycle/facts/vocabulary/participants'
    )
    await writeParticipants(tx, ctx.case, parsed.value, {
      source: 'hearing',
      transitionId: await latestMoveId(tx, ctx.case, ctx.transition.key),
      on: String(payload.held_on) as CivilDate,
    })
  },
}
