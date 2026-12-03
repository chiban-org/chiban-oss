import { desc } from 'drizzle-orm'
import type { ChecklistItem } from '@/components/notices/NoticeChecklist'
import type { Db } from '@/db/client'
import { documents } from '@/db/schema'
import { evidenceOf } from '@/features/documents/evidence'
import { channelLabel } from '@/features/notices/channels'
import { type NoticeStatus, noticeStatus } from '@/features/notices/noticeStatus'
import { packNoticeRule, proofLabelOf, proofLabelOverrides } from '@/features/notices/proofLabels'
import { type ProofMethod, proofMethodsFor } from '@/features/notices/proofMethods'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export interface NoticeWork {
  applicationId: string
  checklist: ChecklistItem[]
  properlyNoticed: boolean
  noticesNotRequired: boolean
  itemChoices: { id: string; label: string }[]
  proofMethods: ProofMethod[]
  proofMethodLabels: Partial<Record<ProofMethod, string>>
  offersAdditionalNotice: boolean
  signAttestations: { proofId: string; label: string }[]
  documentChoices: { id: string; label: string }[]
}

export interface NoticeWorkInput {
  applicationId: string
  setId: string
  hearingOn: CivilDate
  held: boolean
  today: CivilDate
}

function checklistOf(status: NoticeStatus, input: NoticeWorkInput): ChecklistItem[] {
  return status.items.map((i) => ({
    itemId: i.itemId,
    channel: channelLabel(i.channel),
    recipientName: i.recipientName,
    recipientAddress: i.recipientAddress,
    dueOn: formatCivilDate(i.dueOn),
    recommendedOn: i.recommendedOn === null ? null : formatCivilDate(i.recommendedOn),
    proof:
      i.proof === null
        ? null
        : {
            method: proofLabelOf(
              packNoticeRule(i.requirementKey, i.requirementVersion),
              i.proof.method,
            ),
            reference: i.proof.reference,
            effectiveOn: formatCivilDate(i.proof.effectiveOn),
          },
    state: i.state,
    continuity: i.continuity,
    signUnproven: i.continuity === 'awaiting' && compareCivil(input.today, input.hearingOn) > 0,
    continuityOn:
      i.proof?.continuityAttestedOn == null ? null : formatCivilDate(i.proof.continuityAttestedOn),
  }))
}

export async function loadNoticeWork(
  db: Db,
  input: NoticeWorkInput,
  signal: AbortSignal,
): Promise<NoticeWork> {
  const status = await noticeStatus(db, input.setId, signal)
  const docs = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(evidenceOf(input.applicationId))
    .orderBy(desc(documents.seq))
  const checklist = checklistOf(status, input)
  return {
    applicationId: input.applicationId,
    checklist,
    properlyNoticed: status.properlyNoticed,
    noticesNotRequired: status.items.length === 0 && status.noApplicableRequirements,
    itemChoices: checklist.map((i) => ({
      id: i.itemId,
      label: `${i.channel}${i.recipientName === null ? '' : `, ${i.recipientName}`}`,
    })),
    proofMethods: proofMethodsFor(status.items.map((i) => i.channel)),
    proofMethodLabels: proofLabelOverrides(
      status.items.flatMap((i) => packNoticeRule(i.requirementKey, i.requirementVersion) ?? []),
    ),
    offersAdditionalNotice: status.items.some((i) => i.earliestOn !== null),
    signAttestations: status.items.flatMap((i) =>
      input.held && i.continuity === 'awaiting' && i.proof !== null
        ? [{ proofId: i.proof.proofId, label: i.recipientName ?? channelLabel(i.channel) }]
        : [],
    ),
    documentChoices: docs.map((d) => ({ id: d.id, label: d.title })),
  }
}
