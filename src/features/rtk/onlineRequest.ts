import { z } from 'zod'
import { env } from '@/config/env'
import type { Db } from '@/db/client'
import type { MailTransport } from '@/features/mail/transport'
import { publishedWording, townName } from '@/features/notifications/messageSettings'
import { requestReceiptValues, wordingLink } from '@/features/notifications/wording/externalValues'
import { renderWording } from '@/features/notifications/wording/renderWording'
import { requestReceivedWording } from '@/features/notifications/wording/wordingEdits'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { requesterLimitReached } from '@/features/parties/requesterLimits'
import { insertRequest } from '@/features/rtk/requests'
import {
  type ResidencyIssue,
  residencyCategoryIssue,
  residencyStatementRequired,
} from '@/features/rtk/residency'
import { townToday } from '@/features/town/today'
import { log } from '@/server/log'
import { createRateLimiter } from '@/server/rateLimiter'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export const MAX_REQUEST_CHARS = 5000
const HOUR_MS = 60 * 60 * 1000
const PER_ADDRESS = 3
const PER_CLIENT = 10

const byAddress = createRateLimiter({ max: PER_ADDRESS, windowMs: HOUR_MS })
const byClient = createRateLimiter({ max: PER_CLIENT, windowMs: HOUR_MS })

export function resetOnlineRequestLimits(): void {
  byAddress.reset()
  byClient.reset()
}

const OnlineSchema = z.object({
  requesterName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().toLowerCase().email().max(320),
  phone: z.string().trim().min(1).max(40).optional(),
  description: z.string().trim().min(1).max(MAX_REQUEST_CHARS),
  residencyCategory: z.string().trim().min(1).max(100).optional(),
  clientKey: z.string().min(1).max(200),
})

export type OnlineRequestInput = z.input<typeof OnlineSchema>

export interface OnlineRequestReceipt {
  requestId: string
  number: string
  receivedOn: CivilDate
  due: CivilDate | null
  emailed: boolean
}

function takeAllowance(email: string, clientKey: string): boolean {
  byAddress.prune()
  byClient.prune()
  if (byAddress.isLimited(email) || byClient.isLimited(clientKey)) return false
  byAddress.recordFailure(email)
  byClient.recordFailure(clientKey)
  return true
}

async function sendReceipt(
  db: Db,
  mail: MailTransport,
  to: string,
  receipt: Omit<OnlineRequestReceipt, 'emailed' | 'requestId'>,
  signal: AbortSignal,
): Promise<boolean> {
  const [name, overrides] = await Promise.all([townName(db, signal), publishedWording(db, signal)])
  const rendered = renderWording(
    requestReceivedWording(overrides, receipt.due !== null),
    { ...requestReceiptValues(receipt), 'town.name': name },
    wordingLink('rtk_request_received', env.BASE_URL),
  )
  const sent = await mail.send({ to, ...rendered }, signal)
  if (!sent.ok) log.warn('[rtk] online request receipt not sent', receipt.number)
  return sent.ok
}

export interface OnlineRequestContext {
  db: Db
  mail: MailTransport
  signal: AbortSignal
  now?: Date
}

export async function submitOnlineRequest(
  context: OnlineRequestContext,
  input: OnlineRequestInput,
): Promise<
  Result<
    OnlineRequestReceipt,
    'invalid' | 'rate_limited' | 'requester_limit_reached' | ResidencyIssue
  >
> {
  const { db, mail, signal, now = new Date() } = context
  signal.throwIfAborted()
  const parsed = OnlineSchema.safeParse(input)
  if (!parsed.success) return err('invalid')
  const value = parsed.data
  const required = await residencyStatementRequired(db, signal)
  const issue = residencyCategoryIssue(value.residencyCategory, required)
  if (issue !== null) return err(issue)
  if (!takeAllowance(value.email, value.clientKey)) return err('rate_limited')
  const receivedOn = await townToday(db, now, signal)
  const requesterContact = [value.email, value.phone].filter((v) => v !== undefined).join(', ')
  const created = await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    if (await requesterLimitReached(tx, requesterContact, receivedOn)) return null
    return await insertRequest(
      tx,
      {
        receivedOn,
        receivedVia: 'portal',
        requesterName: value.requesterName,
        requesterContact,
        description: value.description,
        residencyCategory: value.residencyCategory,
        residencyStatementRequired: required,
        createdBy: null,
      },
      { kind: 'system', job: 'rtk.online_request' },
      signal,
      now,
    )
  })
  if (created === null) return err('requester_limit_reached')
  const receipt = { number: created.number, receivedOn, due: created.due }
  const emailed = await sendReceipt(db, mail, value.email, receipt, signal)
  return ok({ requestId: created.requestId, ...receipt, emailed })
}
