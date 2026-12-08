'use server'

import { appealVoteCopy, isAppealVoteError, nodeVotesOf } from '@/features/appeals/appealVotes'
import { addAppealNode } from '@/features/appeals/graph'
import { boardErrorCopy } from '@/features/boards/errorCopy'
import { generateDecisionDocuments } from '@/features/decisions/decisionDocuments'
import { recordDecisionDelivery } from '@/features/decisions/delivery'
import { fileDecision } from '@/features/decisions/fileDecision'
import { recordNoMajority } from '@/features/decisions/noMajorityVote'
import { type DecisionError, recordDecision } from '@/features/decisions/recordDecision'
import { recordDecisionRecording, recordFinalWrittenApproval } from '@/features/decisions/recording'
import { recordRegionalTransmittal } from '@/features/decisions/regionalTransmittal'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { NO_MAJORITY_OUTCOME } from '@/features/lifecycle/steps/bodyVoteParams'
import { getObjectStore } from '@/features/storage/objectStore'
import type { ActionResult } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import type { Result } from '@/types/result'
import { errorOrField } from '../formFields'
import {
  ADD_APPEAL_NODE_FORM,
  type BoardVoteForm,
  DECISION_ONLY_FORM,
  FILE_DECISION_FORM,
  RECORD_DECISION_FORM,
  RECORD_DECISION_NO_HEARING_FORM,
  RECORD_DELIVERY_FORM,
  RECORD_FINAL_APPROVAL_FORM,
  RECORD_REGISTRY_FORM,
} from './forms'

const DECIDED = 'Decision recorded. The filing deadline has started.'
const NO_MAJORITY = 'No majority recorded. The application stays where it is.'

async function recordBoardVote(
  context: Parameters<Parameters<typeof runStaffForm>[2]>[0],
  input: BoardVoteForm & { hearingId: string | null },
): Promise<Result<unknown, DecisionError>> {
  const { db, actor, signal } = context
  const { reasons, outcome, ...rest } = input
  if (outcome === NO_MAJORITY_OUTCOME) return await recordNoMajority(db, actor, rest, signal)
  return await recordDecision(
    db,
    actor,
    { ...rest, outcome, reasonsForDisapproval: reasons ?? '' },
    signal,
  )
}

function voteRefusal(recorded: Result<unknown, DecisionError>): ActionResult | null {
  if (recorded.ok || typeof recorded.error !== 'object' || !('voteProblem' in recorded.error))
    return null
  return { ok: false, error: moveProblemCopy(recorded.error.voteProblem) }
}

function recordedMessage(outcome: string): string {
  return outcome === NO_MAJORITY_OUTCOME ? NO_MAJORITY : DECIDED
}

export async function recordDecisionAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RECORD_DECISION_FORM, async (context, input) => {
    const recorded = await recordBoardVote(context, input)
    return (
      voteRefusal(recorded) ??
      errorOrField(recorded, recordedMessage(input.outcome), {
        future_date: 'votedOn',
        already_final: 'finalMunicipalApproval',
      })
    )
  })
}

export async function recordDecisionWithoutHearingAction(
  formData: FormData,
): Promise<ActionResult> {
  return await runStaffForm(formData, RECORD_DECISION_NO_HEARING_FORM, async (context, input) => {
    const recorded = await recordBoardVote(context, { ...input, hearingId: null })
    if (!recorded.ok && typeof recorded.error === 'object' && 'meetingBefore' in recorded.error) {
      return refuseField('meetingId', boardErrorCopy(recorded.error.meetingBefore))
    }
    return (
      voteRefusal(recorded) ??
      errorOrField(recorded, recordedMessage(input.outcome), {
        future_date: 'votedOn',
        before_meeting: 'votedOn',
        before_receipt: 'votedOn',
        before_acceptance: 'votedOn',
        not_found: 'meetingId',
        already_final: 'finalMunicipalApproval',
      })
    )
  })
}

export async function generateDecisionDocumentsAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, DECISION_ONLY_FORM, async ({ db, actor, signal }, input) =>
    errorOrField(
      await generateDecisionDocuments(db, getObjectStore(), actor, input.decisionId, signal),
      'Notice of Decision and decision letter created.',
    ),
  )
}

export async function fileDecisionAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, FILE_DECISION_FORM, async ({ db, actor, signal }, input) => {
    const filed = await fileDecision(db, actor, input, signal)
    if (!filed.ok) {
      return errorOrField(filed, '', {
        future_date: 'filedOn',
        before_vote: 'filedOn',
        document_not_found: 'minutesDocumentId',
        wrong_document: 'minutesDocumentId',
      })
    }
    return {
      ok: true,
      message: filed.value.late
        ? 'Decision filed late. A 30 day amendment window now runs from today.'
        : 'Decision and minutes filed and shown on the public site.',
    }
  })
}

export async function transmittalAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, DECISION_ONLY_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordRegionalTransmittal(db, actor, input.decisionId, signal)
    if (!result.ok) return errorOrField(result, '')
    return {
      ok: true,
      message: result.value.met
        ? 'Every recipient has timely proof. The transmittal deadline is met.'
        : 'Transmittal checklist is ready. Record proof for each recipient.',
    }
  })
}

export async function recordDeliveryAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RECORD_DELIVERY_FORM, async ({ db, actor, signal }, input) =>
    errorOrField(await recordDecisionDelivery(db, actor, input, signal), 'Delivery recorded.', {
      future_date: 'deliveredOn',
      before_vote: 'deliveredOn',
      method_not_allowed: 'method',
    }),
  )
}

export async function recordFinalApprovalAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    RECORD_FINAL_APPROVAL_FORM,
    async ({ db, actor, signal }, input) =>
      errorOrField(
        await recordFinalWrittenApproval(db, actor, input, signal),
        'Final written approval recorded. The recording period has started.',
        { future_date: 'approvedOn', before_vote: 'approvedOn' },
      ),
  )
}

export async function recordRegistryAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RECORD_REGISTRY_FORM, async ({ db, actor, signal }, input) =>
    errorOrField(await recordDecisionRecording(db, actor, input, signal), 'Recording saved.', {
      future_date: 'recordedOn',
      before_approval: 'recordedOn',
      after_period: 'recordedOn',
      document_not_found: 'certificateDocumentId',
    }),
  )
}

export async function addAppealNodeAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(
    formData,
    ADD_APPEAL_NODE_FORM,
    async ({ db, actor, signal }, input) => {
      const { outcome, linked, appellantName, votesFor, votesAgainst, votesAbstain, votesRecused } =
        input
      const votes = nodeVotesOf({ votesFor, votesAgainst, votesAbstain, votesRecused })
      const added = await addAppealNode(
        db,
        actor,
        {
          parentId: input.parentId,
          kind: input.kind,
          occurredOn: input.occurredOn,
          finalMunicipalApproval: input.finalMunicipalApproval,
          ...(outcome === '' ? {} : { outcome }),
          ...(appellantName === null ? {} : { appellantName }),
          ...(votes === undefined ? {} : { votes }),
          linkedComponent: linked === 'yes',
        },
        signal,
      )
      if (!added.ok && isAppealVoteError(added.error)) {
        return refuseField('votesFor', appealVoteCopy(added.error))
      }
      return errorOrField(added, 'Recorded on the appeal graph.', {
        future_date: 'occurredOn',
        before_parent: 'occurredOn',
        duplicate_step: 'kind',
        route_not_allowed: 'kind',
        not_final: 'kind',
        before_reinstatement: 'occurredOn',
        filed_during_hold: 'occurredOn',
        already_final: 'finalMunicipalApproval',
        wrong_outcome: 'outcome',
      })
    },
  )
}
