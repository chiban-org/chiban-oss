import type { Db, Tx } from '@/db/client'
import { transactionResult } from '@/db/transactionResult'
import { flagIssuedListStale } from '@/features/abutters/staleList'
import { loadApplicationContext } from '@/features/applications/context'
import { lockApplication } from '@/features/applications/lockApplication'
import { TERMINAL_STATES } from '@/features/applications/states'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { type ProximitySuggestion, suggestProximity } from '@/features/boards/proximitySuggestion'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { recomputeDeterminationClocks } from '@/features/clocks/recomputeForDetermination'
import { saveAnswer } from '@/features/determinations/answers'
import { applicableDeterminationKeys, applicationScope } from '@/features/determinations/applicable'
import {
  packDeterminations,
  proximityDetermination,
  regionalImpactDetermination,
} from '@/features/determinations/declared'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { Determination } from '@/features/packs/schema'
import { mayManageAbutters } from '@/features/rosters/manage'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

const MIN_REASON_LENGTH = 10

export interface RecordDeterminationInput {
  applicationId: string
  key: string
  answer: string
  reason: string
  supplierKey: string | null
  reference?: string | null
}

export type DeterminationError =
  | 'forbidden'
  | 'not_found'
  | 'application_closed'
  | 'workflow_owned'
  | 'not_applicable_to_application'
  | 'unknown_determination'
  | 'unknown_answer'
  | 'reason_required'
  | 'supplier_required'
  | 'unknown_supplier'
  | 'reference_required'

type DeclaredAnswer = Determination['answers'][number]

function suggestionAgrees(suggestion: ProximitySuggestion | null, answer: DeclaredAnswer): boolean {
  if (suggestion === null) return false
  if (suggestion.state !== 'known' && suggestion.state !== 'stale') return false
  return suggestion.value.within === answer.satisfies
}

function reasonRequired(
  answer: DeclaredAnswer,
  reason: string,
  suggestion: ProximitySuggestion | null,
): boolean {
  if (reason.length >= MIN_REASON_LENGTH) return false
  if (answer.requires === 'reason') return true
  return answer.requires === 'reason_unless_suggested' && !suggestionAgrees(suggestion, answer)
}

async function usedByApplication(
  tx: Tx,
  applicationId: string,
  determinationKey: string,
  signal: AbortSignal,
): Promise<boolean> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  const scope = app === null ? undefined : applicationScope(app.typeBody)
  return scope !== undefined && applicableDeterminationKeys(scope).includes(determinationKey)
}

export async function recordDetermination(
  db: Db,
  actor: Actor,
  input: RecordDeterminationInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, DeterminationError>> {
  signal.throwIfAborted()
  if (!(await mayManageAbutters(db, actor.userId, signal))) return err('forbidden')
  const determination = packDeterminations().find((d) => d.key === input.key)
  if (determination === undefined) return err('unknown_determination')
  if (regionalImpactDetermination()?.key === determination.key) return err('workflow_owned')
  const answer = determination.answers.find((a) => a.key === input.answer)
  if (answer === undefined) return err('unknown_answer')
  const reason = input.reason.trim()
  const asksSupplier = answer.requires === 'supplier'
  const supplierKey = asksSupplier ? (input.supplierKey?.trim() ?? '') : ''
  if (asksSupplier && supplierKey === '') return err('supplier_required')
  const asksReference = answer.requires === 'reference'
  const reference = asksReference ? (input.reference?.trim() ?? '') : ''
  if (asksReference && reference === '') return err('reference_required')
  const isProximity = proximityDetermination()?.determination.key === determination.key
  return await transactionResult<void, DeterminationError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const state = await lockApplication(tx, input.applicationId)
    if (state === null) return err('not_found')
    if (TERMINAL_STATES.includes(state)) return err('application_closed')
    if (!(await usedByApplication(tx, input.applicationId, determination.key, signal))) {
      return err('not_applicable_to_application')
    }
    const suggested = isProximity
      ? await suggestProximity(tx, input.applicationId, now, signal)
      : null
    if (reasonRequired(answer, reason, suggested)) return err('reason_required')
    if (asksSupplier) {
      const contacts = await getRegionalContacts(tx, signal)
      if (!contacts.waterSuppliers.some((s) => s.key === supplierKey)) {
        return err('unknown_supplier')
      }
    }
    const storedSupplier = asksSupplier ? supplierKey : null
    await saveAnswer(tx, {
      applicationId: input.applicationId,
      determinationKey: determination.key,
      answer: answer.key,
      suggested,
      reason: isProximity || reason !== '' ? reason : null,
      reference: asksReference ? reference : null,
      supplierKey: storedSupplier,
      determinedBy: actor.userId,
      determinedOn: await townToday(tx, now, signal),
    })
    await recomputeDeterminationClocks(
      tx,
      actor,
      input.applicationId,
      { determinationKey: determination.key, answer: answer.key },
      signal,
    )
    await flagIssuedListStale(tx, input.applicationId, signal)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'determination.record',
        entityType: 'application',
        entityId: input.applicationId,
        after: {
          key: determination.key,
          answer: answer.key,
          reason,
          supplierKey: storedSupplier,
        },
      },
      signal,
    )
    return ok(undefined)
  })
}
