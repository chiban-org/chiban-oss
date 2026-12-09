import {
  currentWording as currentWordingIn,
  withWording as withWordingIn,
  wordingFor as wordingForIn,
} from '@/features/notifications/wording/wordingChanges'
import type { Wording } from '@/features/notifications/wording/wordingDefaults'
import type { WordingKey } from '@/features/notifications/wording/wordingKeys'
import type {
  NotificationWordingBody,
  WordingOverrides,
} from '@/features/notifications/wording/wordingSchema'
import { requestReceivedWithoutDate } from '@/features/notifications/wording/wordingStandard'
import { acknowledgementEnabled, packVocabulary } from '@/features/packs/vocabulary'

function packWords() {
  return { ...packVocabulary(), recordsAcknowledgement: acknowledgementEnabled() }
}

export {
  insertField,
  isChanged,
  withDefault,
} from '@/features/notifications/wording/wordingChanges'

export function wordingFor(key: WordingKey, overrides: WordingOverrides | undefined): Wording {
  return wordingForIn(key, overrides, packWords())
}

export function requestReceivedWording(
  overrides: WordingOverrides | undefined,
  dated: boolean,
): Wording {
  const wording = wordingFor('rtk_request_received', overrides)
  const namesDue = `${wording.subject}\n${wording.body}`.includes('{{request.due}}')
  return dated || !namesDue ? wording : requestReceivedWithoutDate(packWords())
}

export function currentWording(body: NotificationWordingBody, key: WordingKey): Wording {
  return currentWordingIn(body, key, packWords())
}

export function withWording(
  body: NotificationWordingBody,
  key: WordingKey,
  change: Partial<Wording>,
): NotificationWordingBody {
  return withWordingIn(body, key, change, packWords())
}
