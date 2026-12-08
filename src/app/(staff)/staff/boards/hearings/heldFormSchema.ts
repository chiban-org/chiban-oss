import { inputField } from '@/features/input/field'
import {
  type ParticipantLine,
  participantLines,
} from '@/features/lifecycle/facts/vocabulary/participantLines'
import { err, ok } from '@/types/result'
import { MARK_HELD_FORM } from './forms'

export const PARTICIPANTS_COPY =
  'Enter one participant per line, like "Pat Rowe | oral" or "Pat Rowe | 4 Elm Street | written".'

function hearingParticipants(raw: unknown) {
  const parsed = participantLines(typeof raw === 'string' ? raw : '')
  if (!parsed.ok || parsed.value.some((line) => line.mode === null)) return err(PARTICIPANTS_COPY)
  return ok<ParticipantLine[]>(parsed.value)
}

export const HELD_FORM = MARK_HELD_FORM.extend({ participants: inputField(hearingParticipants) })
