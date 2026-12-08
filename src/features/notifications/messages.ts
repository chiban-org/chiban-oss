import { env } from '@/config/env'
import type { NotificationEvent } from '@/db/schema'
import type { SystemClaimLink } from '@/features/contractors/systemClaim'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { wordingValues } from '@/features/notifications/messageValues'
import type { NotificationPayload } from '@/features/notifications/queue'
import { caseNoun } from '@/features/notifications/wording/caseNouns'
import {
  type RenderedMessage,
  renderWording,
  type WordingLink,
} from '@/features/notifications/wording/renderWording'
import { wordingFor } from '@/features/notifications/wording/wordingEdits'
import type { WordingValues } from '@/features/notifications/wording/wordingFields'
import type { WordingKey } from '@/features/notifications/wording/wordingKeys'
import type { WordingOverrides } from '@/features/notifications/wording/wordingSchema'

export type Rendered = RenderedMessage

export interface Context {
  applicationId: string
  case?: CaseRef
  payload: NotificationPayload
  townName: string
  wording?: WordingOverrides
  claim?: Pick<SystemClaimLink, 'link' | 'days'>
}

const OPEN = 'Open the application'

function applicationLink(ctx: Context): WordingLink {
  if (ctx.claim === undefined) {
    return { href: `${env.BASE_URL}/portal/applications/${ctx.applicationId}`, label: OPEN }
  }
  return {
    href: ctx.claim.link,
    label: 'Claim the application',
    note: `You do not have an account with the town yet. This link lets you claim the application and follow it online. It works once and expires in ${ctx.claim.days} days.`,
  }
}

function reviewLink(ctx: Context): WordingLink {
  const { assignmentId } = ctx.payload
  const href =
    assignmentId === undefined
      ? `${env.BASE_URL}/staff/reviews`
      : `${env.BASE_URL}/staff/reviews/${assignmentId}`
  return { href, label: OPEN }
}

function staffRecordLink(ctx: Context): WordingLink {
  if (ctx.case !== undefined && ctx.case.kind !== 'application') {
    return {
      href: `${env.BASE_URL}/staff/cases/${ctx.case.kind}/${ctx.case.id}`,
      label: 'Open the case',
    }
  }
  return { href: `${env.BASE_URL}/staff/applications/${ctx.applicationId}`, label: OPEN }
}

const portalLink = (): WordingLink => ({ href: `${env.BASE_URL}/portal`, label: OPEN })
const boardLink = (): WordingLink => ({
  href: `${env.BASE_URL}/board`,
  label: 'Open the board pages',
})

function valuesOf(ctx: Context): WordingValues {
  return wordingValues({
    payload: ctx.payload,
    townName: ctx.townName,
    claimed: ctx.claim !== undefined,
  })
}

function caseValuesOf(ctx: Context): WordingValues {
  return {
    ...valuesOf(ctx),
    'case.noun': ctx.case === undefined ? '' : caseNoun(ctx.case.kind),
    'case.number': ctx.payload.number,
  }
}

function render(
  key: WordingKey,
  link: (ctx: Context) => WordingLink,
  values: (ctx: Context) => WordingValues = valuesOf,
) {
  return (ctx: Context): Rendered =>
    renderWording(wordingFor(key, ctx.wording), values(ctx), link(ctx))
}

type Builder = (ctx: Context) => Rendered

function withoutEmptyReference(source: string): string {
  return source
    .replace(/ {2,}/g, ' ')
    .replace(/ +([:,.])/g, '$1')
    .replace(/([:,]),/g, '$1')
}

function renderCase(key: WordingKey): Builder {
  const rendered = render(key, staffRecordLink, caseValuesOf)
  return (ctx) => {
    const message = rendered(ctx)
    return {
      subject: withoutEmptyReference(message.subject),
      text: withoutEmptyReference(message.text),
      html: withoutEmptyReference(message.html),
    }
  }
}

const correctedForParty = render('permit_corrected', applicationLink)
const correctedForRemoved = render('permit_corrected_contractor_removed', portalLink)

export const MESSAGES: Record<NotificationEvent, Builder> = {
  application_submitted: render('application_submitted', applicationLink),
  fees_due: render('fees_due', applicationLink),
  payment_received: render('payment_received', applicationLink),
  application_issued: render('application_issued', applicationLink),
  application_denied: render('application_denied', applicationLink),
  inspection_scheduled: render('inspection_scheduled', applicationLink),
  inspection_rescheduled: render('inspection_rescheduled', applicationLink),
  inspection_cancelled: render('inspection_cancelled', applicationLink),
  inspection_result: render('inspection_result', applicationLink),
  permit_corrected: (c) =>
    c.payload.contractorRemoved === true ? correctedForRemoved(c) : correctedForParty(c),
  review_assigned: render('review_assigned', reviewLink),
  board_comment_requested: render('board_comment_requested', boardLink),
  clock_due_soon: render('clock_due_soon', staffRecordLink),
  clock_overdue: render('clock_overdue', staffRecordLink),
  decision_filed: render('decision_filed', applicationLink),
  case_clock_due_soon: renderCase('case_clock_due_soon'),
  case_clock_overdue: renderCase('case_clock_overdue'),
}
