import { PDFDocument } from 'pdf-lib'
import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardMergeValues, getBoard } from '@/features/boards/townBoards'
import { formatMinuteOfDay, HEARING_KIND_LABELS } from '@/features/hearings/labels'
import { noticeHearingOf } from '@/features/hearings/noticeHearing'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { noticePropertyLocation } from '@/features/notices/propertyLocation'
import { documentFrame } from '@/features/pdf/documentFrame'
import { loadPermitData, mergeContextOf } from '@/features/permits/permitData'
import { townTemplate } from '@/features/templates/findTemplate'
import { type DocumentInput, renderDocument } from '@/features/templates/templateBlocks'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import { err, ok, type Result } from '@/types/result'

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

const MAIL_CHANNELS = new Set(['verified_mail', 'certified_mail', 'first_class_mail'])

interface NoticeRecipient {
  recipientName: string | null
  recipientAddress: string | null
}

export interface HearingNoticeInput {
  input: DocumentInput
  recipients: NoticeRecipient[]
  pins: string[]
}

export async function hearingNoticeInput(
  db: Db,
  setId: string,
  signal: AbortSignal,
): Promise<HearingNoticeInput | null> {
  const hearing = await noticeHearingOf(db, setId, signal)
  if (hearing === null) return null
  const app = await loadApplicationContext(db, hearing.applicationId, signal)
  const data = await loadPermitData(db, hearing.applicationId, signal)
  if (app === null || data === null) return null
  const board = hearing.boardId === null ? null : await getBoard(db, hearing.boardId)
  const status = await noticeStatus(db, setId, signal)
  const values = {
    ...mergeContextOf(data),
    ...(await boardMergeValues(db, board)),
    'meeting.date': formatCivilDate(hearing.date),
    'meeting.location': hearing.location,
    'meeting.time':
      hearing.startsAtMinute === null ? null : formatMinuteOfDay(hearing.startsAtMinute),
    'hearing.kind': HEARING_KIND_LABELS[hearing.kind],
    'hearing.kindPhrase': lowerFirst(HEARING_KIND_LABELS[hearing.kind]),
    'notice.issuedOn': formatCivilDate(await townToday(db, new Date(), signal)),
    'notice.propertyLocation': await noticePropertyLocation(db, hearing.applicationId),
  }
  return {
    input: {
      frame: await documentFrame(db, { boardId: hearing.boardId }, signal),
      context: { values },
    },
    recipients: status.items.filter((i) => MAIL_CHANNELS.has(i.channel)),
    pins: app.pins.templates,
  }
}

export function recipientInput(base: DocumentInput, recipient: NoticeRecipient): DocumentInput {
  return {
    ...base,
    context: {
      ...base.context,
      values: {
        ...base.context.values,
        'notice.recipientName': recipient.recipientName ?? '',
        'notice.recipientAddress': recipient.recipientAddress ?? '',
      },
    },
  }
}

export async function renderNoticeLetters(
  db: Db,
  actor: Actor,
  setId: string,
  signal: AbortSignal,
): Promise<Result<Uint8Array, 'forbidden' | 'no_template' | 'not_found'>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  const loaded = await hearingNoticeInput(db, setId, signal)
  if (loaded === null) return err('not_found')
  const template = await townTemplate(db, 'hearing_notice', loaded.pins, signal)
  if (template === null) return err('no_template')
  const out = await PDFDocument.create()
  for (const recipient of loaded.recipients) {
    const pdf = await renderDocument(
      'hearing_notice',
      template,
      recipientInput(loaded.input, recipient),
    )
    if (!pdf.ok) return err('no_template')
    const loadedPdf = await PDFDocument.load(pdf.value)
    for (const page of await out.copyPages(loadedPdf, loadedPdf.getPageIndices())) {
      out.addPage(page)
    }
  }
  return ok(await out.save())
}
