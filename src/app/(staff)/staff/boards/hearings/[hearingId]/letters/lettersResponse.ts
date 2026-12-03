import { db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { renderNoticeLetters } from '@/features/hearings/noticeLetters'
import { pdfOk, toResponse } from '@/features/pdf/pdfResponse'
import { missingTemplatePage, missingTemplateText } from './missingTemplate'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function plainResponse(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

export async function noticeLettersResponse(
  request: Request,
  actor: Actor,
  setId: string,
  signal: AbortSignal,
): Promise<Response> {
  const letters = await renderNoticeLetters(db, actor, setId, signal)
  if (letters.ok) return toResponse(pdfOk(letters.value), request.headers.get('accept'))
  if (letters.error === 'forbidden')
    return plainResponse(403, 'You do not have permission to print notice letters.')
  if (letters.error === 'no_template') {
    const canEdit = await hasCapability(db, actor.userId, 'config.edit', signal)
    return request.headers.get('accept')?.includes('text/html') === true
      ? new Response(missingTemplatePage(canEdit), {
          status: 409,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      : plainResponse(409, missingTemplateText(canEdit))
  }
  return plainResponse(404, 'Not found')
}
