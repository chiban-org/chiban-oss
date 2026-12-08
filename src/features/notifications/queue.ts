import { eq, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import {
  applications,
  inspections,
  type NotificationEvent,
  notificationOutbox,
  projectParties,
} from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseNumberOf } from '@/features/lifecycle/store/caseRow'
import { type RecipientRole, resolveRecipients } from '@/features/notifications/recipients'

export interface NotificationPayload {
  number: string
  discriminator?: string
  amountCents?: number
  receiptNumber?: string
  assignmentId?: string
  inspectionLabel?: string
  onDate?: string
  atTime?: string
  previousDate?: string
  previousTime?: string
  result?: string
  revision?: number
  contractorRemoved?: boolean
  boardName?: string
  projectTitle?: string
  commentBy?: string
  applicantName?: string
  clockLabel?: string
  dueOn?: string
  outcomeLabel?: string
  filedOn?: string
}

export interface CaseQueueInput {
  event: NotificationEvent
  owner: CaseRef
  recipientUserIds: string[]
  discriminator?: string
  extra?: Partial<Omit<NotificationPayload, 'number' | 'discriminator'>>
}

export interface QueueInput {
  event: NotificationEvent
  applicationId: string
  recipientUserIds: string[]
  recipientPartyIds?: string[]
  discriminator?: string
  extra?: Partial<Omit<NotificationPayload, 'number' | 'discriminator'>>
}

const PARTY_ROLES = ['applicant', 'owner', 'agent'] as const

const APPLICANT_NAME = sql<string | null>`(select ${projectParties.name} from ${projectParties}
  where ${projectParties.projectId} = ${applications.projectId}
    and ${projectParties.role} = 'applicant' and ${projectParties.removedAt} is null
  order by ${projectParties.addedAt} limit 1)`
export const INSPECTION_PARTY_ROLES = ['applicant', 'owner', 'agent', 'contractor'] as const

function recipientRows(
  input: Pick<QueueInput, 'recipientUserIds' | 'recipientPartyIds'>,
): { recipientUserId?: string; recipientPartyId?: string }[] {
  return [
    ...[...new Set(input.recipientUserIds)].map((recipientUserId) => ({ recipientUserId })),
    ...[...new Set(input.recipientPartyIds ?? [])].map((recipientPartyId) => ({
      recipientPartyId,
    })),
  ]
}

export async function queueNotification(
  tx: Tx,
  input: QueueInput,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const recipients = recipientRows(input)
  if (recipients.length === 0) return
  const [app] = await tx
    .select({ number: applications.number, applicantName: APPLICANT_NAME })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
  if (app === undefined) return
  const payload: NotificationPayload = {
    number: app.number,
    ...(app.applicantName === null ? {} : { applicantName: app.applicantName }),
    ...(input.discriminator === undefined ? {} : { discriminator: input.discriminator }),
    ...input.extra,
  }
  await tx
    .insert(notificationOutbox)
    .values(
      recipients.map((recipient) => ({
        event: input.event,
        applicationId: input.applicationId,
        caseKind: 'application' as const,
        caseId: input.applicationId,
        payload,
        ...recipient,
      })),
    )
    .onConflictDoNothing()
}

async function noticeNumberOf(tx: Tx, owner: CaseRef): Promise<string> {
  if (owner.kind !== 'inspection') return (await caseNumberOf(tx, owner)) ?? ''
  const [row] = await tx
    .select({ number: applications.number })
    .from(inspections)
    .innerJoin(applications, eq(applications.id, inspections.applicationId))
    .where(eq(inspections.id, owner.id))
  return row?.number ?? ''
}

export async function queueCaseNotification(
  tx: Tx,
  input: CaseQueueInput,
  signal: AbortSignal,
): Promise<void> {
  const { owner, ...rest } = input
  if (owner.kind === 'application') {
    await queueNotification(tx, { ...rest, applicationId: owner.id }, signal)
    return
  }
  signal.throwIfAborted()
  const recipients = recipientRows(input)
  if (recipients.length === 0) return
  const payload: NotificationPayload = {
    number: await noticeNumberOf(tx, owner),
    ...(input.discriminator === undefined ? {} : { discriminator: input.discriminator }),
    ...input.extra,
  }
  await tx
    .insert(notificationOutbox)
    .values(
      recipients.map((recipient) => ({
        event: input.event,
        applicationId: null,
        caseKind: owner.kind,
        caseId: owner.id,
        payload,
        ...recipient,
      })),
    )
    .onConflictDoNothing()
}

export async function queueForParties(
  tx: Tx,
  input: Omit<QueueInput, 'recipientUserIds'> & { roles?: readonly RecipientRole[] },
  signal: AbortSignal,
): Promise<void> {
  const { roles, ...rest } = input
  const { userIds, partyIds } = await resolveRecipients(
    tx,
    input.applicationId,
    roles ?? PARTY_ROLES,
  )
  await queueNotification(
    tx,
    { ...rest, recipientUserIds: userIds, recipientPartyIds: partyIds },
    signal,
  )
}
